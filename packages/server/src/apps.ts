import { spawn } from "node:child_process";
import { join, win32 } from "node:path";
import { cliEnv } from "@rightthere/llm";
import { z } from "zod";
import { type CallResult, NotStartedError, type ToolInfo, type ToolSource } from "./tool-source.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 4 * 1024 * 1024;
const MAX_TEXT = 20_000;

const windowFields = z.object({ id: z.string(), title: z.string(), path: z.string() });
const answer = z.object({
  refused: z.string().optional(),
  windows: z.array(windowFields).optional(),
  parts: z
    .array(
      z.object({
        ref: z.string(),
        depth: z.number(),
        kind: z.string(),
        name: z.string().nullable(),
        value: z.string().nullable(),
        states: z.array(z.string()),
      }),
    )
    .optional(),
  more: z.boolean().optional(),
  done: z.boolean().optional(),
  programs: z.array(z.object({ name: z.string(), id: z.string() })).optional(),
});
export type AppAnswer = z.infer<typeof answer>;
type Request = {
  action: "windows" | "read" | "click" | "fill" | "startable" | "close";
} & Record<string, unknown>;
/** Asks the system about windows. Throws `NotStartedError` when nothing was clicked or filled. */
export type AskApps = (request: Request, signal?: AbortSignal) => Promise<AppAnswer>;

/** One helper process for each request, so a program that hangs cannot take us with it. */
export const askApps: AskApps = (request, signal) =>
  new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const root = process.env.SystemRoot ?? "C:\\Windows";
    const [program, args] = windows
      ? [
          join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"],
        ]
      : ["/usr/bin/osascript", ["-l", "JavaScript"]];
    const helper = join(import.meta.dirname, windows ? "apps-windows.ps1" : "apps-mac.js");
    const names = ["SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "PATH"];
    const child = spawn(program, [...args, helper], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: Object.fromEntries(names.map((name) => [name, process.env[name]])),
      signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]),
    });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) child.kill();
      else chunks.push(chunk);
    });
    child.stderr.resume();
    const finish = (failed: boolean) => {
      const lines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/).filter(Boolean);
      const started = lines[0] === '{"started":true}';
      const last = lines.at(-1);
      if (!failed && last && (!started || lines.length > 1)) {
        try {
          return resolve(answer.parse(JSON.parse(last)));
        } catch {
          // Said below.
        }
      }
      reject(
        started
          ? new Error("The program did not say whether it worked. Read the window to see.")
          : new NotStartedError("The program did not answer. It may be busy or closed."),
      );
    };
    child.once("error", () => finish(true));
    child.once("close", (code) => finish(code !== 0));
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(request));
  });

/**
 * Programs that would give a bot more than one app: a way to run commands, the web without our
 * browser's rules, the system's settings, stored passwords, or RightThere and its approvals.
 */
const BLOCKED = new RegExp(
  `^(${[
    "rightthere|electron|node|claude|codex",
    "cmd|powershell|powershell_ise|pwsh|windowsterminal|wt|conhost|openconsole|wsl|bash|sh|zsh|mintty|git-.*",
    "python.*|pyw?|idle|wscript|cscript|mshta|rundll32|regsvr32|msiexec|installer|java|javaw|docker desktop",
    "terminal|iterm2?|warp|alacritty|kitty|ghostty|hyper|wezterm.*|putty|tabby",
    "explorer|finder|taskmgr|regedit|mmc|control|systemsettings|system settings|system preferences|activity monitor|msconfig|services|applicationframehost|script editor|automator|shortcuts",
    "chrome|google chrome|msedge|microsoft edge|firefox|brave|brave browser|opera|vivaldi|arc|safari|chromium|zen|tor browser",
    "code|visual studio code|cursor|windsurf|zed|devenv|xcode|idea64|intellij idea|pycharm64|pycharm|webstorm64|webstorm|sublime_text|sublime text|notepad\\+\\+",
    "1password.*|bitwarden|keepass.*|lastpass|dashlane|keychain access|passwords|credentialmanager|protonpass|proton pass|nordpass",
    // As the Start menu and the Applications folder call them.
    "command prompt|windows powershell.*|developer (command|powershell).*|.* command prompt|git (bash|cmd|gui)|node\\.js.*|python .*|idle .*|anaconda.*",
    "file explorer|settings|control panel|windows tools|run|registry editor|task manager|task scheduler|services|computer management|event viewer|local security policy|system configuration|component services|system information|windows security|recovery drive|remote desktop.*|quick assist|odbc.*|iscsi.*|print management|steps recorder|uninstall.*|install .*|.*(setup|installer)",
  ].join("|")})$`,
  "i",
);

/** "C:\...\Notepad.exe" and "/Applications/Notes.app" become "Notepad" and "Notes". */
export const nameOf = (path: string) => win32.basename(path).replace(/\.(exe|app)$/i, "");
export const isBlocked = (path: string) =>
  BLOCKED.test(nameOf(path)) || path.toLowerCase() === process.execPath.toLowerCase();

/** Starts what the list of the system named. No arguments of anyone's go along. */
export function startProgram(id: string): Promise<void> {
  const [program, args] =
    process.platform === "darwin"
      ? ["/usr/bin/open", ["-a", id]]
      : [
          join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe"),
          [`shell:AppsFolder\\${id}`],
        ];
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      env: cliEnv(process.env),
      detached: true,
      stdio: "ignore",
    });
    child.once("error", () =>
      reject(new NotStartedError("It could not be opened from here. The owner can open it.")),
    );
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

const inWindow = {
  window: { type: "string", description: "The id that windows gave." },
  title: { type: "string", description: "The title of that window, exactly." },
};
const inPart = {
  ...inWindow,
  ref: { type: "string", description: "The part, as read gave it, such as 42.1.7." },
  name: { type: "string", description: "The name of that part, exactly. Empty if it has none." },
};
const schema = (properties: Record<string, object>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const TOOLS: ToolInfo[] = [
  {
    name: "windows",
    description:
      "Lists the open windows of the programs on this computer. To open one that is not there, use open. The owner is asked each time. Web browsers, terminals, settings, password managers and RightThere are never listed or opened: when asked for one, say that you may not use it, without calling a tool.",
    inputSchema: schema({}),
    changes: false,
  },
  {
    name: "read",
    description:
      "Reads a window as text: every part with its ref, kind, name and value. Read again after each change, because refs change.",
    inputSchema: schema(inWindow),
    changes: false,
  },
  {
    name: "open",
    description:
      "Opens a program by its name, as the Start menu or the Applications folder shows it. The owner is asked each time.",
    inputSchema: schema({ program: { type: "string", description: "Its exact name." } }),
    changes: true,
  },
  {
    name: "click",
    description:
      "Presses a button, link, menu, tab, list item or check box in a window, named by its ref. Read the window first to get the ref, and read it again after, to see what the press did.",
    inputSchema: schema(inPart),
    changes: true,
  },
  {
    name: "fill",
    description:
      "Replaces the whole text of one box in a window. It does not press Enter. It cannot fill passwords.",
    inputSchema: schema({ ...inPart, text: { type: "string", maxLength: 20_000 } }),
    changes: true,
  },
];

const text = (value: string): CallResult => ({ text: value });
const quote = (value: string) => JSON.stringify(value.replace(/\s+/g, " "));

/**
 * Lets bots use the programs that are open on this computer. There is no list to set up: the owner is
 * asked every single time (see `toolbox.ts`), and the programs above are never offered.
 */
export class Apps implements ToolSource {
  #ask: AskApps;
  #start: (id: string) => Promise<void>;
  /** For each program that a bot opened, the windows that were there before. Those stay. */
  readonly #before = new Map<string, Set<string>>();

  constructor(ask: AskApps = askApps, start = startProgram) {
    this.#ask = ask;
    this.#start = start;
  }

  async list(): Promise<ToolInfo[]> {
    return TOOLS;
  }

  async close(): Promise<void> {}

  /** Nobody is asked to allow a program that no bot may touch. */
  refusal(tool: string, input: Record<string, unknown>): string | undefined {
    if (tool === "open" && isBlocked(String(input.program ?? "").trim())) {
      return "Bots may not open this program.";
    }
    return undefined;
  }

  /** The open windows, without those of programs that no bot may touch. */
  async #open(signal?: AbortSignal) {
    const { windows = [], refused } = await this.#ask({ action: "windows" }, signal);
    if (refused) throw new NotStartedError(refused);
    return windows.filter(({ path }) => !isBlocked(path));
  }

  /** By its name in the system's own list, and only if exactly one program has that name. */
  async #openProgram(wanted: string, signal?: AbortSignal): Promise<CallResult> {
    const { programs = [], refused } = await this.#ask({ action: "startable" }, signal);
    if (refused) throw new NotStartedError(refused);
    const found = programs.filter(({ name }) => name.toLowerCase() === wanted.toLowerCase());
    const [program] = found;
    if (!program || found.length > 1) {
      const near = programs
        .filter(({ name }) => name.toLowerCase().includes(wanted.toLowerCase()) && !isBlocked(name))
        .slice(0, 8)
        .map(({ name }) => name);
      throw new NotStartedError(
        near.length > 0
          ? `No program has exactly that name. Close ones: ${near.join(", ")}.`
          : "No program of that name can be opened.",
      );
    }
    // Both its name and what it points at: an entry may be named one thing and start another.
    if (isBlocked(program.name) || isBlocked(program.id)) {
      throw new NotStartedError("Bots may not open this program.");
    }
    const before = await this.#open(signal).catch(() => undefined);
    await this.#start(program.id);
    const key = program.name.toLowerCase();
    if (before && !this.#before.has(key))
      this.#before.set(key, new Set(before.map(({ id }) => id)));
    return text(
      `${program.name} is starting. List the windows to see it. It stays open afterwards, so tell the owner that when you finish.`,
    );
  }

  /**
   * Asks the windows of a program that a bot opened to close, for the owner. The program may still
   * ask to save first. Null when it is not known which windows were the owner's own.
   */
  async closeOpened(program: string, signal?: AbortSignal): Promise<number | null> {
    const name = program.trim().toLowerCase();
    const before = this.#before.get(name);
    if (!before) return null;
    const open = await this.#open(signal);
    const allowed = [...new Set(open.map(({ path }) => path))];
    let asked = 0;
    for (const { id, title, path } of open) {
      const itsOwn = `${title}\n${nameOf(path)}`.toLowerCase().includes(name);
      if (before.has(id) || !itsOwn) continue;
      const result = await this.#ask({ action: "close", window: id, title, allowed }, signal);
      if (result.refused) throw new NotStartedError(result.refused);
      asked++;
    }
    return asked;
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    if (tool === "open") return this.#openProgram(String(input.program ?? ""), signal);
    if (tool !== "windows" && tool !== "read" && tool !== "click" && tool !== "fill") {
      throw new NotStartedError(`There is no tool "${tool}".`);
    }
    const open = await this.#open(signal);
    if (tool === "windows") {
      const lines = open.map(({ id, title, path }) => `${id} ${nameOf(path)}: ${quote(title)}`);
      return text(lines.join("\n") || "No program that you may use is open.");
    }
    // The helper checks that the window belongs to one of these.
    const allowed = [...new Set(open.map(({ path }) => path))];
    const result = await this.#ask({ ...input, action: tool, allowed }, signal);
    if (result.refused) throw new NotStartedError(result.refused);
    if (tool === "read") return text(describe(result));
    return text("Done. Read the window to see what changed.");
  }
}

function describe({ parts = [], more = false }: AppAnswer): string {
  let shown = "";
  for (const { ref, depth, kind, name, value, states } of parts) {
    if (!name && !value && states.length === 0 && /^(Pane|Group|Custom|Unknown)$/.test(kind)) {
      continue;
    }
    const line = [
      " ".repeat(Math.min(depth, 12)) + ref,
      kind,
      quote(name ?? ""),
      value && value !== name ? `= ${JSON.stringify(value)}` : "",
      ...states,
    ];
    const next = `${line.filter(Boolean).join(" ")}\n`;
    if (shown.length + next.length > MAX_TEXT) {
      more = true;
      break;
    }
    shown += next;
  }
  if (!shown) return "This window shows nothing that can be read.";
  return more ? `${shown}[There is more that is not shown.]` : shown.trimEnd();
}

import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { join, win32 } from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { settings } from "./schema.ts";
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
});
export type AppAnswer = z.infer<typeof answer>;
type Request = { action: "windows" | "read" | "click" | "fill" } & Record<string, unknown>;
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
  ].join("|")})$`,
  "i",
);

/** "C:\...\Notepad.exe" and "/Applications/Notes.app" become "Notepad" and "Notes". */
export const nameOf = (path: string) => win32.basename(path).replace(/\.(exe|app)$/i, "");
export const isBlocked = (path: string) =>
  BLOCKED.test(nameOf(path)) || path.toLowerCase() === process.execPath.toLowerCase();

const allowedFields = z.array(z.string().min(1).max(1000)).max(50);

function readAllowed(db: Db): string[] {
  const row = db.select().from(settings).where(eq(settings.name, "apps")).get();
  // The list of blocked programs may have grown since.
  return row ? allowedFields.parse(JSON.parse(row.value)).filter((path) => !isBlocked(path)) : [];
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
      "Lists the open windows of the programs on this computer that the owner lets bots use, and which of those programs are not open.",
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
    description: "Opens one of the programs that windows lists.",
    inputSchema: schema({ program: { type: "string", description: "Its name in that list." } }),
    changes: true,
  },
  {
    name: "click",
    description: "Presses a button, link, menu, tab, list item or check box in a window.",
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

/** Lets bots use the programs on this computer that the owner chose. */
export class Apps implements ToolSource {
  #db: Db;
  #ask: AskApps;
  #start: (path: string) => Promise<void>;

  constructor(db: Db, ask: AskApps = askApps, start = startProgram) {
    this.#db = db;
    this.#ask = ask;
    this.#start = start;
  }

  async list(): Promise<ToolInfo[]> {
    return TOOLS;
  }

  async close(): Promise<void> {}

  /** What the owner can choose from: what they chose before, and what is open now. */
  async choices(signal?: AbortSignal): Promise<{ path: string; name: string; on: boolean }[]> {
    const allowed = readAllowed(this.#db);
    const { windows = [], refused } = await this.#ask({ action: "windows" }, signal);
    if (refused) throw new NotStartedError(refused);
    const open = windows.map(({ path }) => path).filter((path) => !isBlocked(path));
    return [...new Set([...allowed, ...open])]
      .map((path) => ({ path, name: nameOf(path), on: allowed.includes(path) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async allow(path: string, on: boolean): Promise<void> {
    const others = readAllowed(this.#db).filter((one) => one !== path);
    if (on) {
      if (isBlocked(path)) throw new NotStartedError("Bots may not use this program.");
      if (!(await stat(path).catch(() => undefined))) {
        throw new NotStartedError("This program is not there any more.");
      }
      others.push(path);
    }
    const value = JSON.stringify(allowedFields.parse(others));
    this.#db
      .insert(settings)
      .values({ name: "apps", value })
      .onConflictDoUpdate({ target: settings.name, set: { value } })
      .run();
  }

  refusal(): string | undefined {
    if (readAllowed(this.#db).length > 0) return undefined;
    return "The owner has not allowed any program yet. They can in Settings, Connectors, Programs.";
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    const allowed = readAllowed(this.#db);
    if (allowed.length === 0) {
      throw new NotStartedError(
        "The owner has not allowed any program yet. They can in Settings, Connectors, Programs.",
      );
    }
    if (tool === "open") {
      const path = allowed.find((one) => nameOf(one) === input.program);
      if (!path) throw new NotStartedError("The owner has not allowed this program.");
      await this.#start(path);
      return text(`${nameOf(path)} is starting. List the windows to see it.`);
    }
    if (tool !== "windows" && tool !== "read" && tool !== "click" && tool !== "fill") {
      throw new NotStartedError(`There is no tool "${tool}".`);
    }
    const result = await this.#ask({ ...input, action: tool, allowed }, signal);
    if (result.refused) throw new NotStartedError(result.refused);
    if (tool === "windows") {
      // Titles of other programs can be private, so the bot never sees them.
      const mine = (result.windows ?? []).filter(({ path }) => allowed.includes(path));
      const closed = allowed.filter((path) => !mine.some((window) => window.path === path));
      return text(
        [
          ...mine.map(({ id, title, path }) => `${id} ${nameOf(path)}: ${quote(title)}`),
          ...closed.map((path) => `Not open: ${nameOf(path)}`),
        ].join("\n"),
      );
    }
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

function startProgram(path: string): Promise<void> {
  const [program, args] =
    process.platform === "darwin" ? ["/usr/bin/open", ["-a", path]] : [path, []];
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { detached: true, stdio: "ignore" });
    child.once("error", () =>
      reject(new NotStartedError("It could not be opened from here. The owner can open it.")),
    );
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

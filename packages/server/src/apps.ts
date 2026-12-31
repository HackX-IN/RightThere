import { spawn } from "node:child_process";
import { join } from "node:path";
import { cliEnv } from "@rightthere/llm";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { labelInput, POINT, POINTED, type Point } from "./guide.ts";
import { isBlocked, type NeverProgram, nameOf, neverUsed, type Program } from "./programs.ts";
import { bots } from "./schema.ts";
import {
  type CallResult,
  NotStartedError,
  RefusedError,
  type ToolInfo,
  type ToolSource,
} from "./tool-source.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 4 * 1024 * 1024;
const MAX_TEXT = 20_000;

const program = z.object({
  path: z.string(),
  names: z.array(z.string()).optional(),
  signer: z.string().optional(),
  bundle: z.string().optional(),
});
const windowFields = program.extend({ id: z.string(), title: z.string() });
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
  /** Where a part is on the screen: left, top, width and height. */
  bounds: z
    .tuple([z.number(), z.number(), z.number().positive(), z.number().positive()])
    .optional(),
  programs: z.array(z.object({ name: z.string(), id: z.string() })).optional(),
  program: program.optional(),
});
export type AppAnswer = z.infer<typeof answer>;
type Request = {
  action: "windows" | "read" | "place" | "click" | "fill" | "startable" | "identify" | "close";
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
const POINT_TOOL: ToolInfo = {
  name: POINT,
  description:
    "Shows the owner where a part of a window is, with a box and a label over the screen. It clicks nothing. For questions such as where something is or how to do it themselves. Works only for a part of the window you read last.",
  inputSchema: schema({ ...inPart, label: labelInput }),
  changes: false,
  safe: true,
};

/** So long after reading a window a bot may point at its parts. */
const FOUND_MS = 15 * 60_000;
const MAX_FOUND = 50;
interface Found {
  window: string;
  title: string;
  names: Map<string, string>;
  until: number;
}

const text = (value: string): CallResult => ({ text: value });
const quote = (value: string) => JSON.stringify(value.replace(/\s+/g, " "));

const BLOCKED = "Bots may not use this program.";
const isNever = ({ name }: NeverProgram) =>
  `The owner said that you may never use ${name}. Tell them so in plain words, and do not try another way.`;

/** The owner's list for a bot. A bot that is not known gets no program at all. */
export function neverOf(db: Db, botId: string): NeverProgram[] {
  const bot = db.select({ never: bots.never }).from(bots).where(eq(bots.id, botId)).get();
  if (!bot) throw new RefusedError(BLOCKED);
  return bot.never;
}

/**
 * Lets bots use the programs that are open on this computer. There is no list of allowed ones: the
 * owner is asked every single time (see `toolbox.ts`). What `programs.ts` blocks is never offered, and
 * neither is what the owner put on the list of the bot.
 */
export class Apps implements ToolSource {
  #ask: AskApps;
  #start: (id: string) => Promise<void>;
  readonly #never: (botId: string) => NeverProgram[];
  /** Programs of the windows seen last, so that nobody is asked about one that is not allowed. */
  #seen = new Map<string, Program>();
  /** For each program that a bot opened, the windows that were there before. Those stay. */
  readonly #before = new Map<string, Set<string>>();
  readonly #point: Point | undefined;
  /** What each bot read last in each chat, because it may point at nothing else. */
  readonly #found = new Map<string, Found>();

  /**
   * `never` reads the owner's list for a bot. When it fails, nothing is looked at or used. Without
   * `point` there is no screen to point at.
   */
  constructor(
    ask: AskApps = askApps,
    start = startProgram,
    never: (botId: string) => NeverProgram[] = () => [],
    point?: Point,
  ) {
    this.#ask = ask;
    this.#start = start;
    this.#never = never;
    this.#point = point;
  }

  async list(): Promise<ToolInfo[]> {
    return this.#point ? [...TOOLS, POINT_TOOL] : TOOLS;
  }

  async close(): Promise<void> {}

  /** Nobody is asked to allow a program that the bot may not touch. */
  refusal(tool: string, input: Record<string, unknown>, botId = ""): string | undefined {
    const never = this.#never(botId);
    if (tool === "open") return this.#whyNot({ path: String(input.program ?? "").trim() }, never);
    const seen = typeof input.window === "string" ? this.#seen.get(input.window) : undefined;
    return seen && this.#whyNot(seen, never);
  }

  #whyNot(one: Program, never: NeverProgram[]): string | undefined {
    if (isBlocked(one)) return BLOCKED;
    const found = neverUsed(one, never);
    return found && isNever(found);
  }

  async #windows(signal?: AbortSignal) {
    const { windows = [], refused } = await this.#ask({ action: "windows" }, signal);
    if (refused) throw new NotStartedError(refused);
    this.#seen = new Map(windows.map((window) => [window.id, window]));
    return windows;
  }

  /** Why a bot may not use a program, or nothing. The owner's list is read again each time. */
  whyNot(program: Program, botId: string): string | undefined {
    return this.#whyNot(program, this.#never(botId));
  }

  /**
   * The one window of a program, for a bot that wants to be let into it. Nobody has said yes yet, so a
   * bot that asks for the wrong one does not hear which others there are.
   */
  async find(program: string, title: string, botId: string, signal?: AbortSignal) {
    const wanted = program.trim();
    const byName = this.whyNot({ path: wanted }, botId);
    if (byName) throw new RefusedError(byName);
    const windows = await this.#windows(signal);
    const same = (text: string) => nameOf(text).toLowerCase() === nameOf(wanted).toLowerCase();
    const named = windows.filter(
      (one) =>
        same(one.path) ||
        one.names?.some(same) ||
        one.title.toLowerCase().endsWith(` - ${wanted.toLowerCase()}`),
    );
    const found = named.filter((one) =>
      one.title.toLowerCase().includes(title.trim().toLowerCase()),
    );
    const [first] = found;
    if (!first) {
      throw new NotStartedError(
        "No such window is open. Open the program first, or ask the owner.",
      );
    }
    // One of them may be forbidden. Which one was meant is not guessed.
    for (const one of found) {
      const why = this.whyNot(one, botId);
      if (why) throw new RefusedError(why);
    }
    const [exact, ...others] = found.filter((one) => one.title === title);
    if (exact && others.length === 0) return exact;
    if (found.length > 1) {
      throw new NotStartedError(
        "This program has several such windows. Ask the owner which title.",
      );
    }
    return first;
  }

  /** What the owner may pick for the list of a bot, without what no bot may use anyway. */
  async startable(signal?: AbortSignal): Promise<{ name: string; id: string }[]> {
    const { programs = [], refused } = await this.#ask({ action: "startable" }, signal);
    if (refused) throw new NotStartedError(refused);
    return programs
      .filter(({ name, id }) => !isBlocked({ path: name }) && !isBlocked({ path: id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** By its name in the system's own list, and only if exactly one program has that name. */
  async #openProgram(
    wanted: string,
    never: NeverProgram[],
    signal?: AbortSignal,
  ): Promise<CallResult> {
    const { programs = [], refused } = await this.#ask({ action: "startable" }, signal);
    if (refused) throw new NotStartedError(refused);
    const found = programs.filter(({ name }) => name.toLowerCase() === wanted.toLowerCase());
    const [program] = found;
    if (!program || found.length > 1) {
      const near = programs
        .filter(({ name }) => name.toLowerCase().includes(wanted.toLowerCase()))
        .filter(({ name }) => !this.#whyNot({ path: name }, never))
        .slice(0, 8)
        .map(({ name }) => name);
      throw new NotStartedError(
        near.length > 0
          ? `No program has exactly that name. Close ones: ${near.join(", ")}.`
          : "No program of that name can be opened.",
      );
    }
    // Its name, what it points at and what that file says it is: an entry may be named one thing and
    // start another.
    const byName =
      this.#whyNot({ path: program.name }, never) ??
      this.#whyNot({ path: program.id }, never) ??
      (never.some(({ id }) => id === program.id) ? isNever(program) : undefined);
    if (byName) throw new RefusedError(byName);
    const { program: file } = await this.#ask({ action: "identify", id: program.id }, signal);
    const byFile = file && this.#whyNot(file, never);
    if (byFile) throw new RefusedError(byFile);
    const before = await this.#windows(signal).catch(() => undefined);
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
    const open = (await this.#windows(signal)).filter((one) => !isBlocked(one));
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
    botId = "",
    _long?: boolean,
    threadId = "",
  ): Promise<CallResult> {
    const never = this.#never(botId);
    if (tool === "open") return this.#openProgram(String(input.program ?? ""), never, signal);
    const chat = `${threadId} ${botId}`;
    const point = tool === POINT ? this.#point : undefined;
    const known = tool === "windows" || tool === "read" || tool === "click" || tool === "fill";
    if (point) this.#mustHaveFound(chat, input);
    const all = await this.#windows(signal);
    const open = all.filter((one) => !this.#whyNot(one, never));
    if (tool === "windows") {
      const lines = open.map(({ id, title, path }) => `${id} ${nameOf(path)}: ${quote(title)}`);
      const shown = lines.join("\n") || "No program that you may use is open.";
      if (never.length === 0) return text(shown);
      const names = never.map(({ name }) => name).join(", ");
      return text(`${shown}\n[The owner said that you may never use: ${names}.]`);
    }
    const target = all.find(({ id }) => id === input.window);
    const refused = target && this.#whyNot(target, never);
    if (refused) throw new RefusedError(refused);
    // The helper checks that the window belongs to one of these.
    const allowed = [...new Set(open.map(({ path }) => path))];
    if (!known) {
      if (!point) throw new NotStartedError(`There is no tool "${tool}".`);
      const { window, title, ref, name } = input;
      const part = { window, title, ref, name };
      const { bounds, refused } = await this.#ask({ ...part, action: "place", allowed }, signal);
      if (refused || !bounds) throw new NotStartedError(refused ?? "This part has no place.");
      await point({ botId, box: bounds, label: String(input.label) }, signal);
      return text(POINTED);
    }
    const result = await this.#ask({ ...input, action: tool, allowed }, signal);
    if (result.refused) throw new NotStartedError(result.refused);
    if (tool === "read") {
      this.#remember(chat, input, result);
      return text(describe(result));
    }
    return text("Done. Read the window to see what changed.");
  }

  #remember(chat: string, input: Record<string, unknown>, { parts = [] }: AppAnswer): void {
    this.#found.delete(chat);
    this.#found.set(chat, {
      ...{ window: String(input.window), title: String(input.title) },
      ...{ names: new Map(parts.map(({ ref, name }) => [ref, (name ?? "").trim()])) },
      until: Date.now() + FOUND_MS,
    });
    const [oldest] = this.#found.keys();
    if (this.#found.size > MAX_FOUND && oldest !== undefined) this.#found.delete(oldest);
  }

  /** Pointing needs no card, so it reaches only what the owner let this bot read. */
  #mustHaveFound(chat: string, { window, title, ref, name }: Record<string, unknown>): void {
    const found = this.#found.get(chat);
    const same = found && found.window === window && found.title === title;
    if (!same || found.until < Date.now()) {
      throw new NotStartedError("Read this window first. You can point only at what you found.");
    }
    if (found.names.get(String(ref)) !== String(name).trim()) {
      throw new NotStartedError("There is no such part in what you read. Read the window again.");
    }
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

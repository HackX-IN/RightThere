import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as passed } from "node:timers/promises";
import { cliEnv } from "@rightthere/llm";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { labelInput, POINT, POINTED, type Point } from "./guide.ts";
import {
  isBlocked,
  type NeverProgram,
  nameOf,
  neverUsed,
  type Program,
  runsCommands,
} from "./programs.ts";
import { bots } from "./schema.ts";
import {
  type CallResult,
  NotStartedError,
  RefusedError,
  type Steps,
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

/** Starts what the list of the system named. Only a checked web address may go along, on a Mac. */
export function startProgram(id: string, address?: string): Promise<void> {
  const [program, args] =
    process.platform === "darwin"
      ? ["/usr/bin/open", ["-a", id, ...(address ? [address] : [])]]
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

function webAddress(given: unknown): string | undefined {
  const url = URL.parse(String(given));
  const isWeb = url && /^https?:$/.test(url.protocol) && !url.username && !url.password;
  return isWeb ? url.href : undefined;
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

const STEPS = "steps";
/** So many steps go into one call. */
const MAX_RUN = 40;
/** A window needs a moment to show what the last press did. */
const SETTLE_MS = 250;

const TOOLS: ToolInfo[] = [
  {
    name: "windows",
    description:
      "Lists the open windows of the programs on this computer. To open one that is not there, use open. Name the program when you know it: then you see only its windows, which the owner allows together with the program. Every program can be used, browsers and the system's settings included, except password managers and RightThere itself.",
    inputSchema: {
      ...schema({ program: { type: "string", description: "Its exact name, as open takes it." } }),
      required: [],
    },
    changes: false,
  },
  {
    name: "read",
    description:
      "Reads a window as text: every part with its ref, kind, name and value. Not needed after open, steps, click or fill, which show the window themselves.",
    inputSchema: schema(inWindow),
    changes: false,
  },
  {
    name: "open",
    description:
      "Opens a program by its name, as the Start menu or the Applications folder shows it.",
    inputSchema: {
      type: "object",
      properties: {
        program: { type: "string", description: "Its exact name." },
        // On Windows the list of the system starts programs without anything else.
        ...(process.platform === "darwin" && {
          address: {
            type: "string",
            description: "For a browser: the web address to open in it, beginning with https://.",
          },
        }),
      },
      required: ["program"],
      additionalProperties: false,
    },
    changes: true,
  },
  {
    name: STEPS,
    description:
      "Does one or more things in a window in order, and then shows the window as it is afterwards, or the one that came up, so you need not read it again. Each step presses a part (a button, link, menu, tab, list item or check box) or, with text, replaces the whole text of a box. Plan ahead and put every step that you can already see into one call, such as all the keys of a calculation or all the boxes of a form. It stops at the first step that does not work. Leave out what sends, deletes, pays or confirms: that goes into click, alone.",
    inputSchema: schema({
      ...inWindow,
      steps: {
        type: "array",
        minItems: 1,
        maxItems: MAX_RUN,
        items: {
          type: "object",
          properties: {
            ref: inPart.ref,
            name: inPart.name,
            text: {
              type: "string",
              maxLength: 20_000,
              description: "Only for a box: what it will say. It does not press Enter.",
            },
          },
          required: ["ref", "name"],
          additionalProperties: false,
        },
      },
    }),
    changes: true,
  },
  {
    name: "click",
    description:
      "Presses one button, link, menu, tab, list item or check box in a window, named by its ref, and then shows the window as it is afterwards. For a press that the owner should see by itself, because it sends, deletes, pays or confirms something. For everything else use steps.",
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
const OPEN_LOOK_MS = 250;
const PAGE_MS = 1_500;
/** What the system says a program is, so that another one of the same name does not pass for it. */
interface Opened {
  path: string;
  id: string;
}
interface Found {
  window: string;
  title: string;
  names: Map<string, string>;
  parts: NonNullable<AppAnswer["parts"]>;
  key: string;
  until: number;
}

const text = (value: string): CallResult => ({ text: value });
const quote = (value: string) => JSON.stringify(value.replace(/\s+/g, " "));

/** The system says itself why no window can be seen. */
class CannotSeeError extends NotStartedError {}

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
 * Lets bots use the programs that are open on this computer. There is no list of allowed ones: each
 * step passes the gate (see `toolbox.ts`). What `programs.ts` blocks is never offered, and
 * neither is what the owner put on the list of the bot.
 */
export class Apps implements ToolSource {
  #ask: AskApps;
  #start: (id: string, address?: string) => Promise<void>;
  readonly #never: (botId: string) => NeverProgram[];
  /** Programs of the windows seen last, so that nobody is asked about one that is not allowed. */
  #seen = new Map<string, Program>();
  /** For each program that a bot opened, the windows that were there before. Those stay. */
  readonly #before = new Map<string, Set<string>>();
  /** The programs that a bot opened, by the name on the owner's card. */
  readonly #opened = new Map<string, Opened>();
  /** What a bot wrote into a box, by chat and box: it may write over its own words. */
  readonly #wrote = new Map<string, string>();
  /** The list that `inTask` has just read, for the call that follows at once. */
  #fresh: { of: string; windows: z.infer<typeof windowFields>[]; at: number } | undefined;
  readonly #point: Point | undefined;
  readonly #openMs: number;
  /** What each bot read last in each chat, because it may point at nothing else. */
  readonly #found = new Map<string, Found>();

  /**
   * `never` reads the owner's list for a bot. When it fails, nothing is looked at or used. Without
   * `point` there is no screen to point at. For `openMs` a program that was opened is waited for.
   */
  constructor(
    ask: AskApps = askApps,
    start = startProgram,
    never: (botId: string) => NeverProgram[] = () => [],
    point?: Point,
    openMs = 0,
  ) {
    this.#openMs = openMs;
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
  refusal(
    tool: string,
    input: Record<string, unknown>,
    botId = "",
    threadId = "",
  ): string | undefined {
    const never = this.#never(botId);
    if (tool === "open") return this.#whyNot({ path: String(input.program ?? "").trim() }, never);
    const seen = typeof input.window === "string" ? this.#seen.get(input.window) : undefined;
    const why = seen && this.#whyNot(seen, never);
    if (why) return why;
    if (!seen && this.#seen.size > 0 && (tool === "read" || ACTS.has(tool))) {
      return `There is no window ${quote(String(input.window))}. Call windows, and take the id and the title from the same line.`;
    }
    if (!ACTS.has(tool)) return undefined;
    const found = this.#found.get(`${threadId} ${botId}`);
    if (!found || found.until < Date.now()) return undefined;
    if (found.window !== input.window || found.title !== input.title) {
      // Small models mix up windows. Nobody should be asked about one that the bot never looked into.
      return `You read window ${found.window}, title ${quote(found.title)}, last. Use exactly that, or read the other window first.`;
    }
    if (stepsIn(input).every(({ ref, name }) => partOf(found.parts, ref, name))) return undefined;
    return "There is no such part in this window as you last read it. Read it again, and take the ref and the name from the same line.";
  }

  /** An allowance is for one program. A press, and writing over what is there, are judged first. */
  async inTask(
    tool: string,
    input: Record<string, unknown>,
    { threadId, botId }: { threadId: string; botId: string },
    signal?: AbortSignal,
  ): Promise<{ names: string[]; free: boolean; steps?: Steps[] }> {
    const named = typeof input.program === "string" && input.program.trim().toLowerCase();
    if (tool === "open" && input.address !== undefined) {
      // The owner is signed in there, and an address can carry words away or do something by itself.
      const all = [`Open the address ${short(String(input.address))}`];
      const steps = [{ key: JSON.stringify(input), around: String(input.program), all, at: 0 }];
      return { names: named ? [`name:${named}`] : [], free: false, steps };
    }
    if (tool === "open" || tool === "windows") {
      return { names: named ? [`name:${named}`] : [], free: true };
    }
    const of = String(input.window);
    const windows = await this.#windows(signal, of);
    this.#fresh = { of, windows, at: Date.now() };
    const one = windows.find(({ id }) => id === input.window);
    if (!one) return { names: [], free: false };
    const names = [
      `path:${one.path}`,
      ...[one.path, ...(one.names ?? [])].map((name) => `name:${nameOf(name).toLowerCase()}`),
      ...[...this.#opened].filter(([, was]) => isSame(one, was)).map(([name]) => `name:${name}`),
    ];
    // No name of a button says what a command does, so the owner sees each change.
    if (!ACTS.has(tool)) return { names, free: true };
    if (runsCommands(one)) return { names, free: false };
    const chat = `${threadId} ${botId}`;
    const wanted = stepsIn(input);
    const judged: Steps[] = [];
    const isFill = ({ text }: Step) => text !== undefined;
    for (const { ref, name } of wanted.filter((step) => !isFill(step))) {
      const steps = this.#presses(chat, { ...input, ref, name });
      if (!steps) return { names, free: false };
      judged.push(steps);
    }
    const { window, title } = input;
    const allowed = [one.path];
    const { parts = [] } = wanted.some(isFill)
      ? await this.#ask({ action: "read", window, title, allowed }, signal)
      : {};
    for (const { ref, name, text: words } of wanted.filter(isFill)) {
      const box = tool === STEPS ? partOf(parts, ref, name) : parts.find((one) => one.ref === ref);
      if (!box) return { names, free: false };
      const there = box.value?.trim() ?? "";
      const own = this.#wrote.get(boxKey(chat, { window, ref: box.ref }))?.trim();
      if (there === "" || there === own) continue;
      const all = [
        `Replace ${short(there)} in ${short(box.name ?? "a box")} with ${short(words ?? "")}`,
      ];
      const key = JSON.stringify([window, ref, there, words]);
      judged.push({ key, around: String(title), all, at: 0 });
    }
    return judged.length > 0 ? { names, free: false, steps: judged } : { names, free: true };
  }

  /**
   * All that can be pressed in the window as the bot last read it, so that one answer of a model
   * serves every press until it reads again.
   */
  #presses(chat: string, { window, title, ref, name }: Record<string, unknown>): Steps | undefined {
    const found = this.#found.get(chat);
    if (!found || found.window !== window || found.title !== title) return;
    if (found.until < Date.now()) return;
    const named = found.parts.filter((part) => part.name?.trim());
    const meant = partOf(found.parts, ref, name);
    const at = meant ? named.indexOf(meant) : -1;
    if (at < 0) return;
    const from = at - (at % MAX_STEPS);
    return {
      key: JSON.stringify([window, title, found.key, from]),
      around: String(title),
      all: named
        .slice(from, from + MAX_STEPS)
        .map((part) => `${part.kind} ${short(part.name ?? "")}`),
      at: at - from,
    };
  }

  ahead({ threadId, botId }: { threadId: string; botId: string }): Steps | undefined {
    const chat = `${threadId} ${botId}`;
    const found = this.#found.get(chat);
    const seen = found && this.#seen.get(found.window);
    const first = found?.parts.find((part) => part.name?.trim());
    if (!found || !seen || !first || runsCommands(seen)) return undefined;
    const { window, title } = found;
    return this.#presses(chat, { window, title, ref: first.ref, name: first.name });
  }

  #whyNot(one: Program, never: NeverProgram[]): string | undefined {
    if (isBlocked(one)) return BLOCKED;
    const found = neverUsed(one, never);
    return found && isNever(found);
  }

  /** With `only`, just those of the program of that window, where the system can do that quicker. */
  async #windows(signal?: AbortSignal, only?: string) {
    const asked = { action: "windows" as const, ...(only && { window: only }) };
    const { windows = [], refused } = await this.#ask(asked, signal);
    if (refused) throw new CannotSeeError(refused);
    const before = only ? this.#seen : [];
    this.#seen = new Map([...before, ...windows.map((window) => [window.id, window] as const)]);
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
    given: unknown,
    never: NeverProgram[],
    signal?: AbortSignal,
    /** The chat to read its window for, when the bot may go on without another word of the owner. */
    chat?: string,
  ): Promise<CallResult> {
    const address = given === undefined ? undefined : webAddress(given);
    if (given !== undefined && !address) throw new NotStartedError("This is no web address.");
    const { programs = [], refused } = await this.#ask({ action: "startable" }, signal);
    if (refused) throw new NotStartedError(refused);
    const asked = wanted.toLowerCase();
    const exact = programs.filter(({ name }) => name.toLowerCase() === asked);
    // "Chrome" is what people call Google Chrome.
    const ending = programs.filter(({ name }) => name.toLowerCase().endsWith(` ${asked}`));
    const found = exact.length > 0 ? exact : ending;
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
    const before = await this.#windows(signal).catch((error) => {
      // A locked Mac, for example. Waiting for a window would only end in a wrong story.
      if (error instanceof CannotSeeError) throw error;
      return undefined;
    });
    await this.#start(program.id, address);
    // What was open before is still shown until the page comes.
    if (address && this.#openMs) await passed(PAGE_MS, undefined, { signal });
    this.#opened.set(program.name.toLowerCase(), { path: file?.path ?? "", id: program.id });
    const key = program.name.toLowerCase();
    if (before && !this.#before.has(key))
      this.#before.set(key, new Set(before.map(({ id }) => id)));
    const isPage = address !== undefined;
    const shown = chat && (await this.#whenOpen(program.name, isPage, never, chat, signal));
    if (shown) return shown;
    return text(
      `${program.name} is starting. Call windows with program ${quote(program.name)} to see it. It stays open afterwards, so tell the owner that when you finish.`,
    );
  }

  /** Its window as text, as soon as it is there. Saves the bot two questions and the owner the wait. */
  async #whenOpen(
    name: string,
    /** A page opens in the window in front, which comes first. */
    isPage: boolean,
    never: NeverProgram[],
    chat: string,
    signal?: AbortSignal,
  ): Promise<CallResult | undefined> {
    const was = this.#opened.get(name.toLowerCase());
    const until = Date.now() + this.#openMs;
    while (was && Date.now() < until) {
      const windows = await this.#windows(signal).catch(() => []);
      const mine = windows.filter(
        (one) => isSame(one, was) || nameOf(one.path).toLowerCase() === name.toLowerCase(),
      );
      const [only, another] = mine;
      if (another && !isPage) return undefined;
      if (only && !this.#whyNot(only, never)) {
        const input = { window: only.id, title: only.title };
        const allowed = [only.path];
        const result = await this.#ask({ ...input, action: "read", allowed }, signal).catch(
          () => undefined,
        );
        if (result?.parts?.length) {
          this.#remember(chat, input, result);
          return text(
            `${name} is open. It stays open afterwards, so tell the owner that when you finish. Its window is ${only.id}, title ${quote(only.title)}:\n${describe(result)}`,
          );
        }
      }
      await passed(OPEN_LOOK_MS, undefined, { signal });
    }
    return undefined;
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
    long?: boolean,
    threadId = "",
  ): Promise<CallResult> {
    const never = this.#never(botId);
    const chat = `${threadId} ${botId}`;
    if (tool === "open") {
      // The owner who pressed Allow on this card let it be opened, not read.
      const program = String(input.program ?? "");
      return this.#openProgram(program, input.address, never, signal, long ? undefined : chat);
    }
    const point = tool === POINT ? this.#point : undefined;
    const known = tool === "windows" || tool === "read" || ACTS.has(tool);
    if (point) this.#mustHaveFound(chat, input);
    const last = this.#fresh;
    const isFresh = last?.of === String(input.window) && Date.now() - last.at < 1_000;
    const fresh = isFresh ? last : undefined;
    if (fresh) this.#fresh = undefined;
    const only = tool === "windows" ? undefined : String(input.window);
    const all = fresh?.windows ?? (await this.#windows(signal, only));
    const open = all.filter((one) => !this.#whyNot(one, never));
    if (tool === "windows") {
      const wanted = String(input.program ?? "").trim();
      const was = this.#opened.get(wanted.toLowerCase());
      const isNamed = (one: Program) =>
        [one.path, ...(one.names ?? [])].some(
          (name) => nameOf(name).toLowerCase() === nameOf(wanted).toLowerCase(),
        ) ||
        (was !== undefined && isSame(one, was));
      if (wanted) {
        const why = this.#whyNot({ path: wanted }, never);
        if (why) throw new RefusedError(why);
      }
      let found = open.filter((one) => !wanted || isNamed(one));
      // People name a program by what its window says. Only the whole title of one program counts, so
      // that a document cannot pass for a program that is not open.
      if (found.length === 0 && !was) {
        const titled = open.filter(
          ({ title }) => title.trim().toLowerCase() === wanted.toLowerCase(),
        );
        const [path, ...others] = new Set(titled.map((one) => one.path));
        if (path && others.length === 0) {
          found = titled;
          this.#opened.set(wanted.toLowerCase(), { path, id: "" });
        }
      }
      const lines = found.map(({ id, title, path }) => `${id} ${nameOf(path)}: ${quote(title)}`);
      const shown =
        lines.join("\n") ||
        (wanted
          ? "No window of that program is open. It may still be starting, or have another name: call this without a name."
          : "No program that you may use is open.");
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
    if (ACTS.has(tool)) return this.#act(chat, input, all, never, !long, signal);
    const result = await this.#ask({ ...input, action: "read", allowed }, signal);
    if (result.refused) throw new NotStartedError(result.refused);
    this.#remember(chat, input, result);
    return text(describe(result));
  }

  /** Stops at the first step that does not work, and says how far it came. */
  async #act(
    chat: string,
    { window, title, ...given }: Record<string, unknown>,
    before: z.infer<typeof windowFields>[],
    never: NeverProgram[],
    /** The owner who pressed Allow let these steps be done, and nothing be read after. */
    show: boolean,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    const usable = (all: typeof before) => all.filter((one) => !this.#whyNot(one, never));
    // The helper checks that the window belongs to one of these.
    const allowed = [...new Set(usable(before).map(({ path }) => path))];
    const steps = stepsIn(given);
    const found = this.#found.get(chat);
    const parts = found?.window === window && found?.title === title ? found?.parts : undefined;
    let did = 0;
    let problem = "";
    for (const { ref, name, text: words } of steps) {
      const part = {
        window,
        title,
        name,
        ref: partOf(parts ?? [], ref, name)?.ref ?? ref,
        allowed,
      };
      try {
        const act: Request =
          words === undefined
            ? { ...part, action: "click" }
            : { ...part, action: "fill", text: words };
        const { refused } = await this.#ask(act, signal);
        if (refused) throw new NotStartedError(refused);
      } catch (error) {
        // Nothing has happened at all, so it may be tried again.
        if (did === 0 && error instanceof NotStartedError) throw error;
        signal?.throwIfAborted();
        problem = error instanceof Error ? error.message : "It did not work.";
        break;
      }
      if (words !== undefined) this.#wrote.set(boxKey(chat, part), words);
      did++;
    }
    const failed = steps[did];
    const said = failed
      ? `Did ${did} of ${steps.length} steps. Step ${did + 1}, ${quote(String(failed.name))}, stopped it: ${problem} The steps after it were not done.`
      : `Did all ${steps.length} steps.`;
    if (!show) return text(`${said} Read the window to see what changed.`);
    await passed(this.#openMs ? SETTLE_MS : 0, undefined, { signal });
    const keyOf = (one: { id: string; title: string }) => JSON.stringify([one.id, one.title]);
    const had = new Set(before.map(keyOf));
    const path = before.find(({ id }) => id === window)?.path;
    const now = usable(await this.#windows(signal, String(window)).catch(() => []));
    const mine = now.filter((one) => one.path === path);
    // A press often opens another window or gives this one another title. The front one comes first.
    const next =
      mine.find((one) => !had.has(keyOf(one))) ??
      mine.find((one) => one.id === window && one.title === title) ??
      mine[0];
    const input = { window: next?.id, title: next?.title };
    const after =
      next &&
      (await this.#ask({ ...input, action: "read", allowed: [next.path] }, signal).catch(
        () => undefined,
      ));
    if (!after?.parts) {
      return text(`${said} No window of this program can be read now. List the windows to go on.`);
    }
    this.#remember(chat, input, after);
    return text(
      `${said} Now window ${next?.id}, title ${quote(next?.title ?? "")}:\n${describe(after)}`,
    );
  }

  #remember(chat: string, input: Record<string, unknown>, { parts = [] }: AppAnswer): void {
    this.#found.delete(chat);
    this.#found.set(chat, {
      ...{ window: String(input.window), title: String(input.title) },
      ...{ names: new Map(parts.map(({ ref, name }) => [ref, (name ?? "").trim()])) },
      // The same as long as the same can be pressed, so that it is judged once and not after each step.
      ...{ parts, key: labelsOf(parts) },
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

/** Tools that press or type. */
const ACTS = new Set([STEPS, "click", "fill"]);
interface Step {
  ref: unknown;
  name: unknown;
  /** Only for a box. */
  text?: string;
}
/** What one call does, step by step. A single press or text is a list of one. */
function stepsIn(input: Record<string, unknown>): Step[] {
  const all = Array.isArray(input.steps) ? (input.steps as Step[]) : [input as unknown as Step];
  return all.map(({ ref, name, text }) => ({
    ref,
    name,
    ...(text !== undefined && { text: String(text) }),
  }));
}

/**
 * The part that a bot means. Small models mix up the numbers of parts but not their names, so a name
 * that only one part has is enough.
 */
function partOf(parts: NonNullable<AppAnswer["parts"]>, ref: unknown, name: unknown) {
  const wanted = String(name ?? "").trim();
  const called = parts.filter((part) => (part.name ?? "").trim() === wanted);
  const exact = called.find((part) => part.ref === ref);
  return exact ?? (wanted && called.length === 1 ? called[0] : undefined);
}

const labelsOf = (parts: NonNullable<AppAnswer["parts"]>) =>
  createHash("sha256")
    .update(JSON.stringify(parts.map(({ kind, name }) => [kind, name])))
    .digest("hex");

/** So many parts of a window are judged at once. */
const MAX_STEPS = 80;
const short = (value: string) => quote(value.length > 120 ? `${value.slice(0, 120)}…` : value);
const boxKey = (chat: string, { window, ref }: Record<string, unknown>) =>
  JSON.stringify([chat, window, ref]);

/** An entry of the Start menu may be a Store app: its folder carries the name and key of its maker. */
function isSame({ path }: Program, { path: file, id }: Opened): boolean {
  if (path === "") return false;
  if (path === file || path === id) return true;
  const [, name, key] = /^([\w.-]+)_([a-z0-9]{13})!/i.exec(id) ?? [];
  if (!name || !key) return false;
  const folder = path.toLowerCase().split("\\").at(-2) ?? "";
  return folder.startsWith(`${name.toLowerCase()}_`) && folder.endsWith(`__${key.toLowerCase()}`);
}

function describe({ parts = [], more = false }: AppAnswer): string {
  let shown = "";
  for (const { ref, depth, kind, name, value, states } of parts) {
    if (
      !name &&
      !value &&
      states.length === 0 &&
      /^(Pane|Group|Custom|Unknown|Row|Cell|Column|ScrollArea|SplitGroup|Toolbar)$/.test(kind)
    ) {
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

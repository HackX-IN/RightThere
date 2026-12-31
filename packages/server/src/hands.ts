import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Touch, Watch } from "./control.ts";
import { NotStartedError, PartlyError } from "./tool-source.ts";

/** Compiling the helper takes a slow PC some seconds. */
const START_MS = 45_000;
const ANSWER_MS = 30_000;
/** Kept a while after a task, because starting it again takes seconds. It watches nothing then. */
const IDLE_MS = 2 * 60_000;
const MAX_LINE = 24 * 1024 * 1024;

const bounds = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const answer = z.object({
  done: z.boolean().optional(),
  refused: z.string().max(500).optional(),
  taken: z.boolean().optional(),
  /** Nothing had been sent when the owner took over, or when it was refused. */
  untouched: z.boolean().optional(),
  failed: z.boolean().optional(),
  bounds: bounds.optional(),
  /** How bright each of 48 x 32 fields of the window is, two digits for each. */
  look: z
    .string()
    .regex(/^[0-9a-f]{3072}$/)
    .optional(),
  size: z.tuple([z.int().positive(), z.int().positive()]).optional(),
  image: z.string().optional(),
  part: z
    .object({
      kind: z.string().max(100),
      names: z.array(z.string().max(300)).max(8),
      edits: z.boolean(),
      secret: z.boolean(),
    })
    .optional(),
});
export type HandsAnswer = z.infer<typeof answer>;
const line = z.union([
  z.object({ ready: z.literal(true) }),
  z.object({ touch: z.enum(["input", "escape"]), late: z.number() }),
  z.object({ id: z.int(), answer }),
]);

export type HandsRequest = {
  action:
    | "capture"
    | "at"
    | "focused"
    | "front"
    | "move"
    | "click"
    | "drag"
    | "scroll"
    | "type"
    | "press"
    | "arm"
    | "watch"
    | "unwatch";
} & Record<string, unknown>;
/** Everything that the rest of RightThere needs from the mouse, the keyboard and the screen. */
export interface HandsLike {
  watch: Watch;
  ask(request: HandsRequest, signal?: AbortSignal): Promise<HandsAnswer>;
  close(): void;
}

/** What starts the helper. Only our own files, with fixed arguments. */
function command(mode: "act" | "watch"): [string, string[]] {
  if (process.platform === "darwin") {
    const file = join(import.meta.dirname, "hands-mac.js");
    return ["/usr/bin/osascript", ["-l", "JavaScript", file, mode]];
  }
  const root = process.env.SystemRoot ?? "C:\\Windows";
  return [
    join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    [
      ...["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"],
      ...["-File", join(import.meta.dirname, "hands-windows.ps1")],
    ],
  ];
}

const startHelper = (mode: "act" | "watch"): ChildProcessWithoutNullStreams => {
  const [program, args] = command(mode);
  const names = ["SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "PATH"];
  return spawn(program, args, {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env: Object.fromEntries(names.map((name) => [name, process.env[name]])),
  });
};
type StartHelper = typeof startHelper;

/** One running helper. When it ends, everything that waited for it fails. */
class Helper {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #waiting = new Map<number, (answer: HandsAnswer | undefined) => void>();
  readonly ready: Promise<void>;
  #last = 0;
  gone = false;

  constructor(
    child: ChildProcessWithoutNullStreams,
    touched: (what: Touch, late: number) => void,
    ended: () => void,
  ) {
    this.#child = child;
    let begin = () => {};
    this.ready = new Promise((resolve, reject) => {
      const late = setTimeout(() => this.kill(), START_MS);
      begin = () => {
        clearTimeout(late);
        resolve();
      };
      const end = () => {
        clearTimeout(late);
        if (this.gone) return;
        this.gone = true;
        reject(new NotStartedError("The mouse and keyboard could not be reached from here."));
        for (const give of this.#waiting.values()) give(undefined);
        this.#waiting.clear();
        ended();
      };
      child.once("error", end);
      child.once("close", end);
    });
    this.ready.catch(() => {});
    child.stderr.resume();
    child.stdin.on("error", () => {});
    createInterface({ input: child.stdout }).on("line", (text) => {
      if (text.length > MAX_LINE) return this.kill();
      let said: z.infer<typeof line>;
      try {
        said = line.parse(JSON.parse(text));
      } catch {
        // Nobody knows what it did, or whether it still watches.
        return this.kill();
      }
      if ("ready" in said) begin();
      else if ("touch" in said) touched(said.touch, said.late);
      else {
        this.#waiting.get(said.id)?.(said.answer);
        this.#waiting.delete(said.id);
      }
    });
  }

  /** Undefined when it ended before it answered. */
  ask(request: HandsRequest): Promise<HandsAnswer | undefined> {
    if (this.gone) return Promise.resolve(undefined);
    const id = ++this.#last;
    return new Promise((resolve) => {
      const late = setTimeout(() => this.kill(), ANSWER_MS);
      this.#waiting.set(id, (said) => {
        clearTimeout(late);
        resolve(said);
      });
      this.#write({ ...request, id });
    });
  }

  /** Heard in the middle of an action on Windows, and after a short one on macOS. */
  halt(): void {
    this.#write({ action: "halt" });
  }

  #write(value: object): void {
    // Only plain characters, so that neither side can cut a letter in two.
    const text = JSON.stringify(value).replace(
      /[^ -~]/g,
      (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
    this.#child.stdin.write(`${text}\n`);
  }

  /** Its end of the pipe closes, so that it lets go of every key and leaves by itself. */
  close(): void {
    this.#child.stdin.end();
    setTimeout(() => this.kill(), 3_000).unref();
  }

  kill(): void {
    this.#child.kill();
  }
}

const LOOKS = new Set<HandsRequest["action"]>(["capture", "at", "focused"]);

/**
 * The owner's mouse and keyboard, and pictures of one window. On Windows one helper does it all and
 * holds the bot back by itself, in the moment of a touch. On macOS a second one watches.
 */
export class Hands implements HandsLike {
  readonly #start: StartHelper;
  readonly #platform: NodeJS.Platform;
  #actor: Helper | undefined;
  #touched: ((what: Touch) => void) | undefined;
  #lost: (() => void) | undefined;
  /** Whether the helper knows that the owner's hands are off. */
  #armed = false;
  #idle: NodeJS.Timeout | undefined;
  /** Milliseconds from the first touch to the helper noticing it. Only hands-live.ts reads it. */
  late: number | undefined;

  constructor(start: StartHelper = startHelper, platform = process.platform) {
    this.#start = start;
    this.#platform = platform;
  }

  async #ready(): Promise<Helper> {
    clearTimeout(this.#idle);
    if (!this.#actor || this.#actor.gone) {
      const actor: Helper = new Helper(
        this.#start("act"),
        (what, late) => this.#touch(what, late),
        () => {
          if (this.#actor === actor) this.#actor = undefined;
          this.#lost?.();
        },
      );
      this.#armed = false;
      this.#actor = actor;
    }
    const actor = this.#actor;
    await actor.ready;
    if (!this.#lost) this.#rest();
    return actor;
  }

  #touch(what: Touch, late: number): void {
    this.late ??= late;
    this.#armed = false;
    this.#touched?.(what);
  }

  watch: Watch = async (touched, lost) => {
    this.#touched = touched;
    this.#lost = lost;
    let watcher: Helper | undefined;
    const end = () => {
      if (this.#touched === touched) {
        this.#touched = undefined;
        this.#lost = undefined;
        this.#armed = false;
        if (this.#actor && !this.#actor.gone) void this.#actor.ask({ action: "unwatch" });
        this.#rest();
      }
      watcher?.kill();
    };
    try {
      const actor = await this.#ready();
      if (this.#platform === "darwin") {
        watcher = new Helper(
          this.#start("watch"),
          (what, late) => this.#touch(what, late),
          () => this.#touched === touched && lost(),
        );
        await watcher.ready;
      } else if (!(await actor.ask({ action: "watch" }))?.done) {
        throw new NotStartedError("The mouse and keyboard cannot be watched.");
      }
      return end;
    } catch (error) {
      end();
      throw error;
    }
  };

  #rest(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => this.close(), IDLE_MS);
    this.#idle.unref();
  }

  /** Throws `NotStartedError` only when it is certain that nothing was clicked or typed. */
  async ask(request: HandsRequest, signal?: AbortSignal): Promise<HandsAnswer> {
    signal?.throwIfAborted();
    const actor = await this.#ready();
    const looks = LOOKS.has(request.action);
    if (!looks) {
      if (!this.#lost) throw new NotStartedError("Nobody watches for the owner's hands.");
      if (!this.#armed) {
        this.#armed = true;
        await actor.ask({ action: "arm" });
      }
      if (signal?.aborted) throw new NotStartedError("Stopped.");
    }
    const halt = () => actor.halt();
    signal?.addEventListener("abort", halt);
    try {
      const said = await actor.ask(request);
      if (said?.refused) {
        if (looks || said.untouched) throw new NotStartedError(said.refused);
        throw new PartlyError(`This may have happened in part. ${said.refused}`);
      }
      if (said?.taken) {
        this.#armed = false;
        if (said.untouched) throw new NotStartedError("The owner took over before this began.");
        throw new Error("The owner took over.");
      }
      if (!said || said.failed) {
        if (looks) throw new NotStartedError("The window could not be looked at.");
        throw new Error("The mouse and keyboard did not say whether it worked.");
      }
      return said;
    } finally {
      signal?.removeEventListener("abort", halt);
    }
  }

  close(): void {
    clearTimeout(this.#idle);
    this.#actor?.close();
    this.#actor = undefined;
  }
}

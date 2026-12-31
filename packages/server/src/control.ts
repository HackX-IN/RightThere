import type { Events } from "./events.ts";
import { NotStartedError, PartlyError } from "./tool-source.ts";

/** What the owner's own hands did. Never which key or where, except that it was Esc. */
export type Touch = "input" | "escape";
/**
 * Starts to watch for the owner's mouse and keyboard, and gives back what ends it. `lost` is called
 * when the watching broke, because then nobody would notice that the owner takes over.
 */
export type Watch = (touched: (what: Touch) => void, lost: () => void) => Promise<() => void>;

export interface ControlTask {
  threadId: string;
  botId: string;
  bot: string;
}
export type ControlState = ControlTask & {
  /** "settling": waits until the owner's hands are off, then goes on. */
  status: "settling" | "acting" | "paused";
};
/** Why a task ended. "lost": the watching broke. "late": it was paused for too long. */
export type StopReason = "owner" | "lost" | "late";

interface Live extends ControlState {
  /** Ends what is going on right now. */
  acting: AbortController | undefined;
  unwatch: (() => void) | undefined;
  /** The watching has been asked for and has not begun yet. */
  starting: boolean;
  lastEscape: number;
  timer: NodeJS.Timeout | undefined;
  stopped: StopReason | undefined;
  /** Called at every change, for whoever waits for one. */
  changed: Set<() => void>;
}

export interface ControlTimes {
  /** Two presses of Esc within this time stop the task. */
  escapeMs: number;
  /** So long nobody touches anything before a bot starts or goes on. */
  quietMs: number;
  /** When the owner's hands never rest, the bot waits for them to press Resume. */
  settleMs: number;
  /** A task that stays paused longer ends. */
  pausedMs: number;
}
const TIMES: ControlTimes = {
  ...{ escapeMs: 350, quietMs: 700 },
  ...{ settleMs: 30_000, pausedMs: 5 * 60_000 },
};

/** The task was stopped, so nothing more of it may run. */
export class StoppedError extends NotStartedError {}
/** The owner took over in the middle of an action, so nobody knows how much of it happened. */
export class TakenOverError extends PartlyError {}

const WHY: Record<StopReason, string> = {
  owner: "The owner stopped this task. Do not go on with it.",
  lost: "RightThere could no longer notice the owner taking over, so it stopped the task.",
  late: "The owner took over and did not say to go on, so the task ended.",
};

/**
 * Lets one bot at a time use the owner's mouse and keyboard, and gives them back at once when the
 * owner touches either. This stands outside the policy gate: nothing there can delay a stop.
 */
export class Control {
  readonly #events: Events;
  readonly #watch: Watch;
  readonly #times: ControlTimes;
  #live: Live | undefined;
  /** Actions of one task run one after the other, also when a model asks for several at once. */
  #last: Promise<unknown> = Promise.resolve();
  readonly #holds = new Map<string, number>();
  #onStop: (threadId: string, reason: StopReason) => void = () => {};

  constructor(events: Events, watch: Watch, times: Partial<ControlTimes> = {}) {
    this.#events = events;
    this.#watch = watch;
    this.#times = { ...TIMES, ...times };
  }

  /** What else has to end with a task: the reply, and what still waits for an approval. */
  onStop(listener: (threadId: string, reason: StopReason) => void): void {
    this.#onStop = listener;
  }

  state(): ControlState | null {
    const live = this.#live;
    if (!live) return null;
    const { threadId, botId, bot, status } = live;
    return { threadId, botId, bot, status };
  }

  /**
   * Runs one action when the owner's hands are off. `work` gets a signal that ends it on a pause or a
   * stop. When it says that nothing had happened yet, it runs again after the owner resumes.
   */
  act<Result>(
    task: ControlTask,
    work: (signal: AbortSignal) => Promise<Result>,
    signal?: AbortSignal,
  ): Promise<Result> {
    const run = this.#last.then(() => this.#act(task, work, signal));
    this.#last = run.catch(() => {});
    return run;
  }

  async #act<Result>(
    task: ControlTask,
    work: (signal: AbortSignal) => Promise<Result>,
    signal?: AbortSignal,
  ): Promise<Result> {
    signal?.throwIfAborted();
    if (this.#live && this.#live.threadId !== task.threadId) {
      throw new NotStartedError(`${this.#live.bot} is using the computer in another chat. Wait.`);
    }
    this.#live ??= {
      ...{ ...task, status: "settling", acting: undefined, unwatch: undefined, starting: false },
      ...{
        lastEscape: Number.NEGATIVE_INFINITY,
        timer: undefined,
        stopped: undefined,
        changed: new Set(),
      },
    };
    const live = this.#live;
    for (;;) {
      await this.#ready(live, signal);
      const acting = new AbortController();
      live.acting = acting;
      try {
        return await work(signal ? AbortSignal.any([signal, acting.signal]) : acting.signal);
      } catch (error) {
        if (live.stopped) throw new StoppedError(WHY[live.stopped]);
        signal?.throwIfAborted();
        if (!acting.signal.aborted) throw error;
        if (error instanceof NotStartedError) continue;
        await this.#ready(live, signal);
        throw new TakenOverError(
          "The owner took over in the middle of this and then let you go on. It may have happened in part. Look at the window again before the next step.",
        );
      } finally {
        live.acting = undefined;
      }
    }
  }

  /**
   * Until everything that holds a chat is over, its task goes on, also between two actions. Returns
   * what lets go. After the last one nothing is watched any more.
   */
  hold(threadId: string): () => void {
    this.#holds.set(threadId, (this.#holds.get(threadId) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = (this.#holds.get(threadId) ?? 1) - 1;
      if (left > 0) this.#holds.set(threadId, left);
      else {
        this.#holds.delete(threadId);
        this.end(threadId);
      }
    };
  }

  /** Waits while the owner has taken over, so that nothing is looked at meanwhile either. */
  async whenNotPaused(threadId: string, signal?: AbortSignal): Promise<void> {
    const live = this.#live;
    if (live?.threadId !== threadId) return;
    while (live.status === "paused" && !live.stopped) {
      signal?.throwIfAborted();
      await this.#change(live, signal);
    }
    if (live.stopped) throw new StoppedError(WHY[live.stopped]);
    signal?.throwIfAborted();
  }

  #change(live: Live, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        live.changed.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      live.changed.add(done);
      signal?.addEventListener("abort", done);
    });
  }

  /** Waits until the bot may act: not paused, watched, and the owner's hands off. */
  async #ready(live: Live, signal?: AbortSignal): Promise<void> {
    if (live.status === "settling" && !live.unwatch && !live.starting) await this.#settle(live);
    while (live.status !== "acting" || live.stopped) {
      if (live.stopped) throw new StoppedError(WHY[live.stopped]);
      signal?.throwIfAborted();
      await this.#change(live, signal);
    }
  }

  async #settle(live: Live): Promise<void> {
    this.#set(live, "settling");
    clearTimeout(live.timer);
    const until = Date.now() + this.#times.settleMs;
    live.starting = true;
    try {
      const unwatch = await this.#watch(
        (what) => this.#touched(live, what, until),
        () => this.#stop(live, "lost"),
      );
      // It may have been stopped or ended while the watching started.
      if (live.stopped || this.#live !== live || live.status !== "settling") unwatch();
      else {
        live.unwatch = unwatch;
        this.#afterQuiet(live);
      }
    } catch {
      this.#stop(live, "lost");
    } finally {
      live.starting = false;
    }
  }

  #afterQuiet(live: Live): void {
    clearTimeout(live.timer);
    live.timer = setTimeout(() => this.#set(live, "acting"), this.#times.quietMs);
  }

  #touched(live: Live, what: Touch, settleUntil: number): void {
    if (live.stopped) return;
    const now = performance.now();
    if (what === "escape") {
      const twice = now - live.lastEscape <= this.#times.escapeMs;
      live.lastEscape = now;
      if (twice) {
        this.#stop(live, "owner");
        return;
      }
    }
    const restless = live.status === "settling" && Date.now() > settleUntil;
    if (live.status === "acting" || restless) this.#pause(live);
    else if (live.status === "settling" && live.unwatch) this.#afterQuiet(live);
  }

  #pause(live: Live): void {
    this.#set(live, "paused");
    live.acting?.abort();
    clearTimeout(live.timer);
    const paused = setTimeout(() => this.#stop(live, "late"), this.#times.pausedMs);
    paused.unref();
    live.timer = paused;
    // Only long enough to see a second Esc. Nothing is watched while no bot acts.
    const { unwatch } = live;
    setTimeout(() => {
      if (live.unwatch !== unwatch || live.status !== "paused") return;
      live.unwatch = undefined;
      unwatch?.();
    }, this.#times.escapeMs + 50);
  }

  /** The owner's word to go on. The bot starts when their hands are off the mouse. */
  resume(threadId: string): void {
    const live = this.#live;
    if (live?.threadId !== threadId || live.status !== "paused") return;
    live.unwatch?.();
    live.unwatch = undefined;
    void this.#settle(live);
  }

  stop(threadId: string): void {
    if (this.#live?.threadId === threadId) this.#stop(this.#live, "owner");
  }

  #stop(live: Live, reason: StopReason): void {
    if (live.stopped) return;
    live.stopped = reason;
    live.acting?.abort();
    this.#let(live);
    this.#onStop(live.threadId, reason);
  }

  /** The task is over, or its chat has nothing running any more. */
  end(threadId?: string): void {
    const live = this.#live;
    if (!live || (threadId && live.threadId !== threadId)) return;
    live.stopped ??= "owner";
    live.acting?.abort();
    this.#let(live);
  }

  #let(live: Live): void {
    clearTimeout(live.timer);
    live.unwatch?.();
    live.unwatch = undefined;
    if (this.#live === live) this.#live = undefined;
    this.#tell(live);
  }

  #set(live: Live, status: Live["status"]): void {
    if (live.stopped) return;
    live.status = status;
    this.#tell(live);
  }

  #tell(live: Live): void {
    for (const listener of [...live.changed]) listener();
    this.#events.working(live.threadId);
  }
}

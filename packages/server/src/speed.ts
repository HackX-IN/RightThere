import type { Tools } from "@rightthere/llm";

const KEPT = 100;

/** Where the time of one reply went, in milliseconds. It holds no text. */
export interface ReplyTimes {
  messageId: number;
  bot: string;
  engine: string;
  model: string;
  /** When the work on it began, as a date. */
  at: number;
  /** From the owner's message to the start, because another reply was still being written. */
  waitedMs: number;
  /** From the start until the model was asked: the prompt, the files and the tools. */
  readyMs?: number;
  /** From the start to the first word. */
  firstMs?: number;
  totalMs?: number;
  tools: { name: string; fromMs: number; ms?: number }[];
}

/** Marks the steps of replies. Only in memory: it is for finding what is slow, not a history. */
export class Speed {
  readonly #queued = new Map<number, number>();
  readonly #done: ReplyTimes[] = [];

  queued(messageId: number): void {
    this.#queued.set(messageId, performance.now());
  }

  begin(about: Pick<ReplyTimes, "messageId" | "bot" | "engine" | "model">) {
    const start = performance.now();
    const since = () => Math.round(performance.now() - start);
    const queued = this.#queued.get(about.messageId);
    this.#queued.delete(about.messageId);
    const waitedMs = queued === undefined ? 0 : Math.round(start - queued);
    const times: ReplyTimes = { ...about, at: Date.now(), waitedMs, tools: [] };
    return {
      /** Another model than the usual one writes this reply. */
      uses: (model: string) => {
        times.model = model;
      },
      ready: () => {
        times.readyMs = since();
      },
      word: () => {
        times.firstMs ??= since();
      },
      /** Also counts a reply that failed or was stopped, up to then. */
      end: () => {
        times.totalMs = since();
        this.#done.push(times);
        if (this.#done.length > KEPT) this.#done.shift();
      },
      timed: (tools: Tools): Tools => ({
        ...tools,
        call: async (name, input) => {
          const step: ReplyTimes["tools"][number] = { name, fromMs: since() };
          times.tools.push(step);
          try {
            return await tools.call(name, input);
          } finally {
            step.ms = since() - step.fromMs;
          }
        },
      }),
    };
  }

  /** The newest first. */
  list(): ReplyTimes[] {
    return this.#done.toReversed();
  }
}

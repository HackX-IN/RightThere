import type { Events } from "./events.ts";

export interface WorkStep {
  id: number;
  messageId: number;
  botId: string;
  bot: string;
  source: string;
  tool: string;
  input: Record<string, unknown>;
  status: "running" | "done" | "failed" | "unknown";
  /** What came back, shortened. */
  result: string;
}

const MAX_STEPS = 40;
const MAX_CHATS = 50;
const MAX_RESULT = 4000;

/**
 * What the bots of a chat are doing right now and did last, for the owner to watch. It stays in
 * memory: tool results are private and are not worth keeping.
 */
export class LiveWork {
  readonly #events: Events;
  readonly #chats = new Map<string, WorkStep[]>();
  #last = 0;

  constructor(events: Events) {
    this.#events = events;
  }

  list(threadId: string): WorkStep[] {
    return this.#chats.get(threadId) ?? [];
  }

  /** Returns what to call when the step is over. */
  start(
    threadId: string,
    step: Omit<WorkStep, "id" | "status" | "result">,
  ): (status: WorkStep["status"], result: string) => void {
    const id = ++this.#last;
    const before = this.list(threadId);
    // The chat used last goes to the end, so that the oldest one is forgotten first.
    this.#chats.delete(threadId);
    this.#chats.set(threadId, [
      ...before.slice(1 - MAX_STEPS),
      { ...step, id, status: "running", result: "" },
    ]);
    for (const chat of this.#chats.keys()) {
      if (this.#chats.size <= MAX_CHATS) break;
      this.#chats.delete(chat);
    }
    this.#events.working(threadId);
    return (status, result) => {
      if (!this.#chats.has(threadId)) return;
      const steps = this.list(threadId).map((one) =>
        one.id === id ? { ...one, status, result: result.slice(0, MAX_RESULT) } : one,
      );
      this.#chats.set(threadId, steps);
      this.#events.working(threadId);
    };
  }
}

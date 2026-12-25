import { EventEmitter, on } from "node:events";

export type AppEvent =
  /** Something changed: fetch it again. Without a thread, anything may have changed. */
  | { type: "changed"; threadId?: string }
  | { type: "typing"; threadId: string; messageId: number; text: string }
  /** A bot started or finished something: see `LiveWork`. */
  | { type: "working"; threadId: string };

export class Events {
  readonly #emitter = new EventEmitter().setMaxListeners(100);

  changed(threadId?: string): void {
    this.#emit({ type: "changed", ...(threadId ? { threadId } : {}) });
  }

  typing(threadId: string, messageId: number, text: string): void {
    this.#emit({ type: "typing", threadId, messageId, text });
  }

  working(threadId: string): void {
    this.#emit({ type: "working", threadId });
  }

  async *listen(signal?: AbortSignal): AsyncGenerator<AppEvent> {
    try {
      for await (const [event] of on(this.#emitter, "event", signal ? { signal } : {})) {
        yield event as AppEvent;
      }
    } catch (error) {
      if (!signal?.aborted) throw error;
    }
  }

  #emit(event: AppEvent): void {
    this.#emitter.emit("event", event);
  }
}

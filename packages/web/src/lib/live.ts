import { useEffect, useState, useSyncExternalStore } from "react";
import { api, isSignedOut, queryClient } from "./api.ts";

/** Text of replies that are still being written, by message. */
const drafts = new Map<number, string>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
/**
 * Words arrive faster than anyone reads, and each one draws the whole reply again. The longer the
 * reply, the more that costs, so the longer it waits for more words.
 */
let drawing = false;
function draw(length: number): void {
  if (drawing) return;
  drawing = true;
  setTimeout(
    () => {
      drawing = false;
      notify();
    },
    Math.min(40 + length / 100, 250),
  );
}

/** A second try writes under the same message, so what the first one wrote has to go. */
export function dropDraft(messageId: number): void {
  if (drafts.delete(messageId)) notify();
}

export function useDraft(messageId: number): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => drafts.get(messageId) ?? "",
  );
}

/** These ask other programs, which takes a second or more. Their screens ask when it matters. */
const SLOW = new Set<unknown>(["engines", "programs"]);

function refresh(threadId: string | undefined): void {
  if (!threadId) {
    void queryClient.invalidateQueries({ predicate: ({ queryKey }) => !SLOW.has(queryKey[0]) });
    return;
  }
  for (const queryKey of [
    ["threads"],
    ["questions"],
    ["messages", threadId],
    ["artifacts", threadId],
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

/** Refreshes at once, then puts what comes shortly after it together, such as many saved steps. */
let gathering: Set<string | undefined> | undefined;
function soon(threadId: string | undefined): void {
  if (gathering) return void gathering.add(threadId);
  const later = new Set<string | undefined>();
  gathering = later;
  refresh(threadId);
  setTimeout(() => {
    gathering = undefined;
    if (later.has(undefined)) refresh(undefined);
    else for (const id of later) refresh(id);
  }, 100);
}

/** Follows the server's changes. Returns false while the connection is down. */
export function useLive(): boolean {
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    void (async () => {
      for (let wait = 500; !signal.aborted; wait = Math.min(wait * 2, 10_000)) {
        try {
          const events = await api.events(undefined, { signal });
          setConnected(true);
          drafts.clear();
          const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
          api.owner.setZone({ zone: timeZone }).catch(() => {});
          // Anything may have changed while the connection was down.
          refresh(undefined);
          wait = 500;
          for await (const event of events) {
            if (event.type === "typing") {
              const text = (drafts.get(event.messageId) ?? "") + event.text;
              drafts.set(event.messageId, text);
              draw(text.length);
            } else if (event.type === "working") {
              void queryClient.invalidateQueries({ queryKey: ["work", event.threadId] });
              void queryClient.invalidateQueries({ queryKey: ["control"] });
            } else soon(event.threadId);
          }
        } catch (error) {
          if (signal.aborted) return;
          if (isSignedOut(error)) return refresh(undefined);
        }
        setConnected(false);
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    })();
    return () => abort.abort();
  }, []);
  return connected;
}

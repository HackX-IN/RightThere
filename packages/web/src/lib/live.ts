import { useEffect, useState, useSyncExternalStore } from "react";
import { api, isSignedOut, queryClient } from "./api.ts";

/** Text of replies that are still being written, by message. */
const drafts = new Map<number, string>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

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

function refresh(threadId: string | undefined): void {
  if (!threadId) {
    void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== "engines" });
    return;
  }
  for (const queryKey of [["threads"], ["messages", threadId], ["artifacts", threadId]]) {
    void queryClient.invalidateQueries({ queryKey });
  }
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
          // Anything may have changed while the connection was down.
          refresh(undefined);
          wait = 500;
          for await (const event of events) {
            if (event.type === "typing") {
              drafts.set(event.messageId, (drafts.get(event.messageId) ?? "") + event.text);
              notify();
            } else refresh(event.threadId);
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

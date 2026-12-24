import { useEffect, useState } from "react";
import type { Thread } from "../lib/api.ts";

const KEY = "seen-messages";

function load(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof saved === "object" && saved !== null ? (saved as Record<string, number>) : {};
  } catch {
    return {};
  }
}

const isFinal = (thread: Thread) =>
  thread.last?.status !== "queued" && thread.last?.status !== "running";

export const isUnread = (thread: Thread, seen: Record<string, number>) =>
  thread.last?.author === "bot" && isFinal(thread) && thread.last.id > (seen[thread.id] ?? 0);

/** The newest message seen in each chat. Looking at a chat marks it as read. */
export function useSeen(open: Thread | undefined): Record<string, number> {
  const [seen, setSeen] = useState(load);
  const id = open?.id;
  const last = open?.last && isFinal(open) ? open.last.id : undefined;
  useEffect(() => {
    if (!id || !last) return;
    const mark = () => {
      if (document.hidden) return;
      setSeen((current) => {
        if ((current[id] ?? 0) >= last) return current;
        const next = { ...current, [id]: last };
        localStorage.setItem(KEY, JSON.stringify(next));
        return next;
      });
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [id, last]);
  return seen;
}

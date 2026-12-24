import { useEffect, useRef } from "react";
import type { Bot, Thread } from "./api.ts";
import { preference } from "./preferences.ts";

const working = (thread: Thread) =>
  thread.last?.status === "queued" || thread.last?.status === "running";

/** Tells the owner that a bot finished or needs them, while they look at something else. */
export function useNotices(
  threads: Thread[] | undefined,
  bots: Bot[],
  onOpen: (id: string) => void,
): void {
  const before = useRef<Map<string, Thread>>(undefined);
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (!threads) return;
    const known = before.current;
    before.current = new Map(threads.map((thread) => [thread.id, thread]));
    // What was there when the page opened is not news.
    if (!known || document.hasFocus()) return;
    for (const thread of threads) {
      const old = known.get(thread.id);
      const { last } = thread;
      if (last?.author !== "bot" || working(thread)) continue;
      const asks = thread.waiting && !old?.waiting;
      if (!asks && old?.last?.id === last.id && !working(old)) continue;
      const name = bots.find(({ id }) => id === thread.botIds[0])?.name ?? last.authorName;
      chime();
      if (preference("notify") === "off" || Notification.permission !== "granted") continue;
      // No words of the chat: these can stay on a locked screen.
      const text = asks
        ? "Needs your OK"
        : last.status === "failed"
          ? "Could not reply"
          : "Replied";
      const notice = new Notification(thread.kind === "group" ? thread.title : name, {
        body: text,
        icon: "/icon.svg",
        tag: thread.id,
        silent: true,
      });
      notice.onclick = () => {
        window.focus();
        open.current(thread.id);
      };
    }
  }, [threads, bots]);
}

/** Two short, soft notes. */
export function chime(): void {
  if (preference("sound") !== "on") return;
  const context = new AudioContext();
  for (const [index, pitch] of [660, 880].entries()) {
    const note = context.createOscillator();
    const volume = context.createGain();
    const at = context.currentTime + index * 0.11;
    note.frequency.value = pitch;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.09, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
    note.connect(volume).connect(context.destination);
    note.start(at);
    note.stop(at + 0.3);
  }
  setTimeout(() => void context.close(), 800);
}

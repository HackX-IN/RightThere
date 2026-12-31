import { Toast } from "@base-ui/react/toast";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  askNotice,
  meetingNotice,
  type Notice,
  type NoticeTarget,
  pausedNotice,
  questionNotice,
  replyNotice,
  telegramNotice,
} from "../notices/compose.ts";
import { facePicture } from "../notices/face.tsx";
import { changes, type News, type World } from "../notices/watch.ts";
import type { Meeting } from "../settings/meetings.tsx";
import { api, type Bot, type Thread, useControl, useQuestions } from "./api.ts";
import { desktop } from "./desktop.ts";
import { preference } from "./preferences.ts";
import { remind } from "./sound.ts";

/** The cards inside the app. `notices/cards.tsx` draws them. */
export const cards = Toast.createToastManager<Notice>();

/** What the owner has in front of them. */
export interface Looking {
  thread?: string | undefined;
  meeting?: string | undefined;
  settings?: string | undefined;
}

interface Facts {
  threads: Thread[] | undefined;
  meetings: Meeting[] | undefined;
  bots: Bot[];
  looking: Looking;
  onOpen: (target: NoticeTarget) => void;
}

const isHere = () => document.hasFocus() && !document.hidden;

export function isSeen(notice: Notice, looking: Looking): boolean {
  const { target, threadId } = notice;
  if (threadId !== undefined && looking.thread === threadId) return true;
  if ("meeting" in target) return looking.meeting === target.meeting;
  return "settings" in target && looking.settings === target.settings;
}

/** Tells the owner what they are waiting for or have to do, unless they are looking at it. */
export function useNotices(facts: Facts): void {
  const { threads, meetings, looking } = facts;
  const telegram = useQuery({ queryKey: ["telegram"], queryFn: () => api.telegram.state() });
  const lines = telegram.data?.connections;
  const control = useControl().data;
  const questions = useQuestions().data;
  const latest = useRef(facts);
  latest.current = facts;
  const before = useRef<World>({});
  const teller = useRef<Teller>(undefined);
  teller.current ??= new Teller(latest);

  useEffect(() => {
    const now: World = {
      threads: threads ?? before.current.threads,
      meetings: meetings ?? before.current.meetings,
      telegram: lines ?? before.current.telegram,
      control,
      questions: questions ?? before.current.questions,
    };
    const { news, over } = changes(before.current, now);
    before.current = now;
    for (const key of over) teller.current?.clear(key);
    if (news.length > 0) void teller.current?.tell(news);
  }, [threads, meetings, lines, control, questions]);

  const { thread, meeting, settings } = looking;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when the owner looks elsewhere.
  useEffect(() => {
    const look = () => teller.current?.clearSeen();
    look();
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, [thread, meeting, settings]);

  // After signing out, nothing of the owner's may stay on the screen.
  useEffect(() => () => teller.current?.clearAll(), []);
}

class Teller {
  readonly #facts: { current: Facts };
  /** What the owner was told and has not looked at yet. */
  readonly #told = new Map<string, Notice>();
  readonly #system = new Map<string, Notification>();
  /** The newest message of a chat before the first reply that the owner did not see. */
  readonly #since = new Map<string, number>();

  constructor(facts: { current: Facts }) {
    this.#facts = facts;
  }

  async tell(news: News[]): Promise<void> {
    const made = await Promise.all(news.map((item) => this.#compose(item).catch(() => undefined)));
    let told = false;
    for (const [index, notice] of made.entries()) {
      const item = news[index];
      // Heard even in the chat that is open: that is what a reminder is for. A browser may refuse.
      if (item?.type === "reply" && notice?.kind === "task" && !notice.bad) {
        void remind(item.messageId).catch(() => undefined);
      }
      if (!notice || preference(`tell-${notice.kind}`) === "off") continue;
      const fewer = item?.type === "asks" && item.fewer;
      // Only puts right what is still shown. The owner was told already.
      if (fewer && !this.#told.has(notice.key)) continue;
      if (isHere() && isSeen(notice, this.#facts.current.looking)) {
        if (notice.threadId) this.#since.delete(notice.threadId);
        continue;
      }
      this.#show(notice);
      told ||= !fewer;
    }
    if (told) chime();
  }

  async #compose(news: News): Promise<Notice | undefined> {
    const { threads = [], meetings = [], bots } = this.#facts.current;
    if (news.type === "paused") return pausedNotice(news.control, bots);
    if (news.type === "question") return questionNotice(news.question);
    if (news.type === "telegram") return telegramNotice(news.line);
    if (news.type === "meeting") return meetingNotice(news.meeting, bots);
    if (news.type === "reply" && !this.#since.has(news.threadId)) {
      this.#since.set(news.threadId, news.since);
    }
    const { messages } = await api.messages.list({ threadId: news.threadId });
    const thread = this.#facts.current.threads?.find(({ id }) => id === news.threadId);
    if (!thread) return;
    if (news.type === "asks") return askNotice(thread, bots, messages);

    const at = messages.findIndex(({ id }) => id === news.messageId);
    const message = messages[at];
    if (!message || thread.asks.length > 0) return;
    const since = this.#since.get(thread.id) ?? 0;
    const count = messages.filter(
      ({ id, author, status }) => author === "bot" && status === "done" && id > since,
    ).length;
    const asked = messages.slice(0, at).findLast(({ author }) => author === "owner");
    const schedules = message.via === "schedule" ? await api.schedules.list() : [];
    const triggers = message.via === "trigger" ? await api.triggers.list() : [];
    const task =
      message.via === "schedule"
        ? (schedules.find((row) => row.botId === message.botId && row.task === asked?.text)
            ?.title ?? "Scheduled task")
        : message.via === "trigger"
          ? (triggers.find((row) => row.threadId === thread.id)?.title ?? "Trigger")
          : undefined;
    const meeting =
      message.via === "meeting"
        ? meetings.find(({ threadId }) => threadId === thread.id)
        : undefined;
    const artifacts =
      meeting || !message.text.trim() ? await api.artifacts.list({ threadId: thread.id }) : [];
    return replyNotice({
      thread: threads.find(({ id }) => id === thread.id) ?? thread,
      message,
      bots,
      count,
      task,
      triggered: message.via === "trigger",
      meeting,
      artifacts: artifacts.filter(({ messageId }) => messageId === message.id),
    });
  }

  #show(notice: Notice): void {
    const { key } = notice;
    this.#told.set(key, notice);
    const away = !isHere();
    const system = away && preference("notify") === "on" && Notification.permission === "granted";
    if (system) void this.#showSystem(notice);
    // A reply only marks its chat in the list: a card for each one gets in the way. An action keeps
    // waiting, so its card is there when the owner comes back.
    if (notice.kind === "reply" || (system && notice.kind !== "approval")) {
      cards.close(key);
      return;
    }
    cards.add({
      id: key,
      title: notice.title,
      description: notice.body,
      type: notice.kind,
      priority: notice.kind === "approval" || notice.bad ? "high" : "low",
      timeout: notice.kind === "approval" ? (away ? 0 : 8000) : notice.bad ? 14_000 : 6000,
      data: notice,
    });
  }

  async #showSystem(notice: Notice): Promise<void> {
    const icon = await facePicture(notice.bot);
    // It may have been read or replaced while the face was drawn.
    if (this.#told.get(notice.key) !== notice) return;
    const { title, body } = preference("discreet") === "on" ? notice.discreet : notice;
    this.#system.get(notice.key)?.close();
    const shown = new Notification(title, {
      body,
      icon: icon ?? "/icon.svg",
      tag: notice.key,
      silent: true,
      requireInteraction: notice.kind === "approval",
    });
    this.#system.set(notice.key, shown);
    shown.onclick = () => {
      window.focus();
      // Only the app can bring back a window that is hidden.
      desktop?.window("show").catch(() => {});
      this.clear(notice.key);
      this.#facts.current.onOpen(notice.target);
    };
  }

  clear(key: string): void {
    const threadId = this.#told.get(key)?.threadId;
    if (threadId) this.#since.delete(threadId);
    this.#told.delete(key);
    this.#system.get(key)?.close();
    this.#system.delete(key);
    cards.close(key);
  }

  clearSeen(): void {
    if (!isHere()) return;
    const { looking } = this.#facts.current;
    if (looking.thread) this.#since.delete(looking.thread);
    for (const [key, notice] of this.#told) if (isSeen(notice, looking)) this.clear(key);
  }

  clearAll(): void {
    for (const key of this.#told.keys()) this.clear(key);
  }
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

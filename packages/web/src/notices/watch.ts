import type { Question, Thread } from "../lib/api.ts";
import type { Meeting } from "../settings/meetings.tsx";

export interface Line {
  id: string;
  username: string;
  problem: string;
}

/** What the app knows. A part is missing until it has loaded. */
export interface World {
  threads?: Thread[] | undefined;
  meetings?: Meeting[] | undefined;
  telegram?: Line[] | undefined;
  /** The bot that has the mouse and the keyboard. Null when none has. */
  control?: Control | null | undefined;
  questions?: Question[] | undefined;
}

export interface Control {
  threadId: string;
  botId: string;
  bot: string;
  status: "settling" | "acting" | "paused";
}

export type News =
  /** The owner took over, and the bot waits for their word. */
  | { type: "paused"; control: Control }
  /** A service that a bot is using wants to know something. */
  | { type: "question"; question: Question }
  /** A chat has new actions that wait for the owner, or with `fewer` some were answered and others still wait. */
  | { type: "asks"; threadId: string; fewer?: true }
  /** A bot stopped working on a reply. `since` is the newest message that was there before. */
  | { type: "reply"; threadId: string; messageId: number; since: number }
  | { type: "meeting"; meeting: Meeting }
  | { type: "telegram"; line: Line };

export const chatKey = (threadId: string) => `chat:${threadId}`;
export const questionKey = (id: string) => `question:${id}`;
export const pausedKey = "paused";
export const meetingKey = (id: string) => `meeting:${id}`;
export const telegramKey = (id: string) => `telegram:${id}`;

const working = ({ last }: Thread) => last?.status === "queued" || last?.status === "running";

/** Trouble that stays until the owner does something. The rest passes, such as a lost network. */
const isLost = ({ problem }: Line) => /token|Another program/i.test(problem);

/**
 * Compares two moments. What was there when the page opened is not news. `over` lists what no
 * longer needs a notification, such as an action that was answered in Telegram.
 */
export function changes(before: World, now: World): { news: News[]; over: string[] } {
  const news: News[] = [];
  const over: string[] = [];

  if (before.threads && now.threads) {
    const known = new Map(before.threads.map((thread) => [thread.id, thread]));
    for (const thread of now.threads) {
      const old = known.get(thread.id);
      known.delete(thread.id);
      if (thread.asks.some((id) => !old?.asks.includes(id))) {
        news.push({ type: "asks", threadId: thread.id });
        continue;
      }
      if (old && old.asks.length > thread.asks.length) {
        if (thread.asks.length > 0) news.push({ type: "asks", threadId: thread.id, fewer: true });
        else over.push(chatKey(thread.id));
      }
      const { last } = thread;
      // The owner stopped it, so they know. What waits for an OK is told already.
      if (last?.author !== "bot" || working(thread) || last.status === "stopped") continue;
      if (thread.asks.length > 0) continue;
      if (old?.last?.id === last.id && !working(old)) continue;
      const since = old?.last ? old.last.id - (working(old) ? 1 : 0) : 0;
      news.push({ type: "reply", threadId: thread.id, messageId: last.id, since });
    }
    for (const id of known.keys()) over.push(chatKey(id));
  }

  if (before.meetings && now.meetings) {
    const known = new Map(before.meetings.map((meeting) => [meeting.id, meeting]));
    for (const meeting of now.meetings) {
      const old = known.get(meeting.id);
      known.delete(meeting.id);
      if (!old || old.status === meeting.status) continue;
      if (["waiting", "failed", "missed"].includes(meeting.status)) {
        news.push({ type: "meeting", meeting });
      } else over.push(meetingKey(meeting.id));
    }
    for (const id of known.keys()) over.push(meetingKey(id));
  }

  if (before.telegram && now.telegram) {
    const known = new Map(before.telegram.map((line) => [line.id, line]));
    for (const line of now.telegram) {
      const old = known.get(line.id);
      known.delete(line.id);
      if (isLost(line) && !(old && isLost(old))) news.push({ type: "telegram", line });
      else if (!line.problem) over.push(telegramKey(line.id));
    }
    for (const id of known.keys()) over.push(telegramKey(id));
  }
  if (now.questions) {
    const known = new Set(before.questions?.map(({ id }) => id));
    for (const question of now.questions) {
      if (!known.delete(question.id)) news.push({ type: "question", question });
    }
    for (const id of known) over.push(questionKey(id));
  }
  if (now.control?.status === "paused") {
    if (before.control?.status !== "paused") news.push({ type: "paused", control: now.control });
  } else if (before.control?.status === "paused") over.push(pausedKey);
  return { news, over };
}

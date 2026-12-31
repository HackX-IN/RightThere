import type { Artifact, Bot, Message, Question, Thread } from "../lib/api.ts";
import { providerName } from "../lib/providers.ts";
import type { Meeting } from "../settings/meetings.tsx";
import {
  type Control,
  chatKey,
  type Line,
  meetingKey,
  pausedKey,
  questionKey,
  telegramKey,
} from "./watch.ts";
import {
  actionItems,
  actionTarget,
  actionWords,
  beforeTasks,
  gist,
  plural,
  short,
} from "./words.ts";

export type NoticeKind = "approval" | "reply" | "task" | "meeting" | "problem";

export type NoticeTarget =
  { thread: string } | { meeting: string } | { settings: "models" | "meetings" | "telegram" };

export interface Notice {
  /** A newer notice with the same key takes the place of this one. */
  key: string;
  kind: NoticeKind;
  /** Something went wrong, whatever it is about. */
  bad?: boolean;
  title: string;
  body: string;
  /** The same without anything a bot or another person wrote, for a screen that others can see. */
  discreet: { title: string; body: string };
  /** Where it happened, in small print. */
  place: string;
  bot?: Pick<Bot, "id" | "name" | "avatar">;
  target: NoticeTarget;
  /** The chat that shows the same, so that opening it is enough. */
  threadId?: string;
  action: string;
}

const placeOf = ({ kind, title }: Thread, name: string) =>
  kind === "group"
    ? `Group · ${short(title, 60)}`
    : title === name || title === "New chat"
      ? "Chat"
      : short(title, 60);

/** Everything that waits for the owner in one chat. */
export function askNotice(thread: Thread, bots: Bot[], messages: Message[]): Notice | undefined {
  const waiting = messages.flatMap((message) =>
    message.actions
      .filter(({ id }) => thread.asks.includes(id))
      .map((action) => ({ ...action, message })),
  );
  const [first] = waiting;
  if (!first) return;
  const name = first.message.authorName;
  const one = waiting.length === 1;
  const target = actionTarget(first.input);
  const words = actionWords(first.source, first.tool, first.input);
  const place = placeOf(thread, name);
  return {
    key: chatKey(thread.id),
    kind: "approval",
    title: one
      ? `${name} wants to ${words}`
      : `${name} needs your OK for ${waiting.length} actions`,
    body: one
      ? target || "Look at the details before you decide."
      : short(
          `First: ${words}${target && (target.startsWith("To ") ? ` to ${target.slice(3)}` : ` · ${target}`)}`,
          180,
        ),
    discreet: { title: `${name} needs your OK`, body: "Open RightThere to see what for." },
    place,
    ...botOf(bots, first.message.botId),
    target: { thread: thread.id },
    threadId: thread.id,
    action: "Review",
  };
}

/** What to do about a failure that the server knows the cause of. */
const REASONS: Record<string, { text: string; models?: true }> = {
  not_installed: {
    text: "The app behind this bot is not installed on this computer.",
    models: true,
  },
  usage_limit: {
    text: "The allowance for this model is used up for now. Try again later, or pick another model.",
  },
  plan_refused: { text: "Your plan does not cover this. Nothing was charged. Pick another model." },
  timeout: { text: "It took too long and was stopped. Open the chat to try again." },
  interrupted: { text: "RightThere was closed before it was done. Open the chat to try again." },
  failed: { text: "Something went wrong. Open the chat to try again." },
};

export interface ReplyFacts {
  thread: Thread;
  message: Message;
  bots: Bot[];
  /** Replies the owner has not seen, this one included. */
  count: number;
  /** The scheduled task that asked for it. */
  task?: string | undefined;
  /** A trigger asked for it, not a schedule. */
  triggered?: boolean;
  /** The meeting whose notes these are. */
  meeting?: Meeting | undefined;
  /** What was made with this reply. */
  artifacts?: Artifact[];
}

export function replyNotice(facts: ReplyFacts): Notice {
  const { thread, message, bots, count, meeting, artifacts = [] } = facts;
  const name = message.authorName;
  const bot = bots.find(({ id }) => id === message.botId);
  const group = thread.kind === "group";
  const task = facts.task && short(facts.task, 60);
  const shared = {
    key: chatKey(thread.id),
    ...botOf(bots, message.botId),
    target: { thread: thread.id },
    threadId: thread.id,
    place: facts.triggered
      ? "Trigger"
      : task
        ? "Scheduled task"
        : meeting
          ? "Meeting"
          : placeOf(thread, name),
    action: "Open",
  };

  if (message.status === "failed") {
    const kind = task ? "task" : meeting ? "meeting" : "problem";
    const discreet = { title: `${name} could not reply`, body: "Open RightThere to see why." };
    if (message.error === "signed_out" && bot) {
      const provider = providerName(bot.engine);
      return {
        ...shared,
        // Every bot with this model has the same trouble, so it is told once.
        key: `sign-in:${bot.engine}`,
        kind: "problem",
        bad: true,
        title: `${name} is signed out of ${provider}`,
        body: `${task ? `“${task}” did not run.` : `${name} could not reply.`} Sign in to ${provider} again, then try once more.`,
        discreet,
        target: { settings: "models" },
        place: "Models",
        action: "Fix it",
      };
    }
    const reason = REASONS[message.error ?? "failed"] ?? { text: message.error ?? "" };
    return {
      ...shared,
      kind,
      bad: true,
      title: task
        ? `${name} could not finish “${task}”`
        : meeting
          ? `No notes from “${short(meeting.title, 60)}”`
          : `${name} could not reply`,
      body: short(reason.text, 180),
      discreet,
      ...(reason.models && { target: { settings: "models" as const }, action: "Fix it" }),
    };
  }

  const made = artifacts[0];
  if (meeting) {
    const notes = artifacts.find(({ kind }) => kind === "document")?.content;
    const items = notes === undefined ? undefined : actionItems(notes);
    const start =
      items === undefined
        ? ""
        : items === 0
          ? "No action items. "
          : `${plural(items, "action item")}. `;
    return {
      ...shared,
      kind: "meeting",
      title: `Notes from “${short(meeting.title, 60)}” are ready`,
      body: `${start}${gist(notes === undefined ? message.text : beforeTasks(notes), 140)}`.trim(),
      discreet: { title: "Meeting notes are ready", body: `${name} wrote them down for you.` },
      action: "Read notes",
    };
  }
  const text =
    gist(message.text) || (made ? `Made “${short(made.title, 80)}”.` : "Open the chat to see it.");
  if (task) {
    return {
      ...shared,
      kind: "task",
      title: `${name} finished “${task}”`,
      body: text,
      discreet: { title: `${name} finished a scheduled task`, body: "Open RightThere to read it." },
    };
  }
  const many = count > 1;
  const chat = short(thread.title, 60);
  return {
    ...shared,
    kind: "reply",
    ...(group && { place: "Group chat" }),
    title: group
      ? many
        ? `${count} new replies in ${chat}`
        : `${name} replied in ${chat}`
      : many
        ? `${name} replied ${count} times`
        : `${name} replied`,
    body: group && many ? `${name}: ${text}` : text,
    discreet: {
      title: !many
        ? `${name} replied`
        : group
          ? `${count} new replies in a group`
          : `${name} replied ${count} times`,
      body: "Open RightThere to read it.",
    },
  };
}

export function pausedNotice(control: Control, bots: Bot[]): Notice {
  const words = {
    title: `${control.bot} is paused`,
    body: "You took over the mouse or keyboard. Resume or stop?",
  };
  return {
    ...{ key: pausedKey, kind: "approval", ...words, discreet: words, place: "Your computer" },
    ...botOf(bots, control.botId),
    ...{ target: { thread: control.threadId }, threadId: control.threadId, action: "Open" },
  };
}

export function questionNotice({ id, source, bot, message, threadId }: Question): Notice {
  const title = `${source} asks you something`;
  const discreet = { title, body: `${bot} waits for your answer.` };
  return {
    ...{ key: questionKey(id), kind: "approval", title, body: short(message, 140), discreet },
    ...{ place: "Your chats", target: { thread: threadId }, threadId, action: "Open" },
  };
}

export function meetingNotice(meeting: Meeting, bots: Bot[]): Notice {
  const found = botOf(bots, meeting.botId);
  const name = found.bot?.name ?? "Your bot";
  const title = `“${short(meeting.title, 60)}”`;
  const shared = {
    key: meetingKey(meeting.id),
    kind: "meeting" as const,
    place: "Meeting",
    ...found,
  };
  if (meeting.status === "waiting") {
    return {
      ...shared,
      title: `${name} is waiting to be let in`,
      body: `Somebody in ${title} has to admit “${name} - AI notes”.`,
      discreet: {
        title: `${name} is waiting to be let in`,
        body: "Somebody in the meeting has to admit it.",
      },
      target: { meeting: meeting.id },
      action: "Open",
    };
  }
  const verb =
    meeting.status === "missed"
      ? "missed"
      : meeting.transcript.length > 0
        ? "had to leave"
        : "could not join";
  return {
    ...shared,
    bad: true,
    title: `${name} ${verb} ${title}`,
    body: short(meeting.problem || "Something went wrong.", 180),
    discreet: { title: `${name} is not in the meeting`, body: "Open RightThere to see why." },
    target: { settings: "meetings" },
    action: "See details",
  };
}

export function telegramNotice(line: Line): Notice {
  return {
    key: telegramKey(line.id),
    kind: "problem",
    bad: true,
    title: `@${line.username} is offline in Telegram`,
    body: `${short(line.problem, 120)} Your bots cannot answer there until you fix it.`,
    discreet: { title: "Telegram is not connected", body: "Open RightThere to fix it." },
    target: { settings: "telegram" },
    place: "Telegram",
    action: "Fix it",
  };
}

function botOf(bots: Bot[], id: string | null): Pick<Notice, "bot"> {
  const bot = bots.find((known) => known.id === id);
  return bot ? { bot } : {};
}

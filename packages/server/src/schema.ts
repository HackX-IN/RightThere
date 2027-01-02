import { IMAGE_TYPES, PDF_TYPE } from "@rightthere/llm";
import { sql } from "drizzle-orm";
import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { DOCUMENT_TYPES } from "./extract.ts";
import type { OwnerRule } from "./owner-rules.ts";
import type { NeverProgram } from "./programs.ts";

const now = sql`(unixepoch() * 1000)`;
const createdAt = () => integer().notNull().default(now);
const id = () =>
  text()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

/** How a bot sounds. "system" is the voice on the owner's computer, which sends nothing anywhere. */
export type Voice = { kind: "system" | "elevenlabs" | "gemini"; name: string };

export const bots = sqliteTable("bots", {
  id: id(),
  name: text().notNull(),
  /** The name in lower case, because mentions ignore case. */
  nameKey: text().notNull().unique(),
  avatar: text().notNull().default(""),
  role: text().notNull().default(""),
  engine: text().notNull(),
  model: text().notNull(),
  /** How hard the model thinks. null leaves it to the provider. */
  effort: text(),
  /** Another model of the same provider, for the steps in a window that the owner allowed. */
  screenModel: text(),
  /**
   * "smart": only what is important waits for the owner (decision 94). "auto": the rules of the tools.
   * "ask": every tool call waits. New bots get "smart" when they are made.
   */
  permission: text({ enum: ["ask", "auto", "smart"] })
    .notNull()
    .default("auto"),
  voice: text({ mode: "json" }).$type<Voice>().notNull().default({ kind: "system", name: "" }),
  /** Programs that it may never look at or use. It only adds to what no bot may use. */
  never: text({ mode: "json" }).$type<NeverProgram[]>().notNull().default([]),
  createdAt: createdAt(),
});

export const threads = sqliteTable("threads", {
  id: id(),
  title: text().notNull(),
  kind: text({ enum: ["direct", "group"] }).notNull(),
  /** Stands in for every message up to and including `summarizedTo`. */
  summary: text().notNull().default(""),
  summarizedTo: integer().notNull().default(0),
  /** What a bot wrote down to finish a task later: ids, paths, how far it got. */
  notes: text().notNull().default(""),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});

export const threadBots = sqliteTable(
  "thread_bots",
  {
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    position: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.threadId, table.botId] })],
);

/**
 * Migration 0021 keeps `messages_fts`, a word index of the texts, with triggers on this table. A
 * migration that builds this table anew has to make the triggers again.
 */
export const messages = sqliteTable(
  "messages",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    /** Null for the owner, and for a bot that was deleted. */
    botId: text().references(() => bots.id, { onDelete: "set null" }),
    author: text({ enum: ["owner", "bot"] }).notNull(),
    /** Kept so old messages stay readable after a bot is renamed or deleted. */
    authorName: text().notNull(),
    text: text().notNull().default(""),
    /** A bot's reply is saved as queued before it runs, so a restart can pick it up again. */
    status: text({ enum: ["queued", "running", "done", "failed", "stopped"] }).notNull(),
    error: text(),
    /** What started it. A reply goes back the same way. */
    via: text({ enum: ["app", "schedule", "trigger", "telegram", "call", "meeting", "voice"] })
      .notNull()
      .default("app"),
    /** What a trigger brought: an email or a webhook's body. It is not the owner's words. */
    event: text(),
    /** How many bots in a row have replied without the owner. */
    hop: integer().notNull().default(0),
    attempts: integer().notNull().default(0),
    /** What the bot wanted to remember. Without an id it was not saved, because the memory was full. */
    memories: text({ mode: "json" })
      .$type<{ id: string | null; text: string }[]>()
      .notNull()
      .default([]),
    /** The tools that ran without asking. Without them a bot doubts what it looked up itself. */
    steps: text({ mode: "json" })
      .$type<
        {
          source: string;
          tool: string;
          about: string;
          status: string;
          auto?: boolean;
          input?: Record<string, unknown>;
        }[]
      >()
      .notNull()
      .default([]),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    index("messages_thread").on(table.threadId, table.id),
    index("messages_status").on(table.status, table.id),
    index("messages_created").on(table.createdAt),
  ],
);

/**
 * What a tool that ran without asking gave back, so the bot still has it in its next turn. Apart
 * from the message because it is not sent to the app.
 */
export const stepResults = sqliteTable(
  "step_results",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    /** Which of the message's steps it belongs to. */
    position: integer().notNull(),
    text: text().notNull(),
  },
  (table) => [index("step_results_message").on(table.messageId)],
);

/** Photos and PDFs that the owner added to a message, and what they said in a voice message. */
export const messageFiles = sqliteTable(
  "message_files",
  {
    id: id(),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    name: text().notNull(),
    type: text({ enum: [...IMAGE_TYPES, PDF_TYPE, "audio/wav", ...DOCUMENT_TYPES] }).notNull(),
    size: integer().notNull(),
    data: blob({ mode: "buffer" }).notNull(),
  },
  (table) => [index("message_files_message").on(table.messageId, table.position)],
);

/** Tokens of work that is no message, such as a summary or an answer in a meeting. */
export const extraUsage = sqliteTable(
  "extra_usage",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    botId: text().references(() => bots.id, { onDelete: "set null" }),
    /** Kept so that the usage of a deleted bot stays readable. */
    botName: text().notNull(),
    inputTokens: integer().notNull(),
    outputTokens: integer().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("extra_usage_created").on(table.createdAt)],
);

export const memories = sqliteTable(
  "memories",
  {
    id: id(),
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    text: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("memories_bot").on(table.botId)],
);

/** Small choices of the owner that the server needs. Never a secret: those are in the vault. */
export const settings = sqliteTable("settings", {
  name: text().primaryKey(),
  value: text().notNull(),
});

export const skills = sqliteTable("skills", {
  id: id(),
  name: text().notNull().unique(),
  description: text().notNull(),
  body: text().notNull(),
  createdAt: createdAt(),
});

export const botSkills = sqliteTable(
  "bot_skills",
  {
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    skillId: text()
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.botId, table.skillId] })],
);

/**
 * A skill, or a change to one, that a bot suggests. It does nothing until the owner saves it. A
 * settled one stays without its text, so that the same reply is not offered again.
 */
export const skillDrafts = sqliteTable(
  "skill_drafts",
  {
    id: id(),
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    /** The reply it comes from. */
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    /** The skill it would change. Without one it is new. */
    skillId: text().references(() => skills.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text().notNull(),
    body: text().notNull(),
    settled: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [index("skill_drafts_message").on(table.messageId)],
);

/** Documents that the owner gave a bot. Only their words are kept. */
export const botDocuments = sqliteTable(
  "bot_documents",
  {
    id: id(),
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Of the file as it was added. */
    size: integer().notNull(),
    text: text().notNull(),
    /** The file held more than is kept. */
    cut: integer({ mode: "boolean" }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("bot_documents_name").on(table.botId, table.name)],
);

export const artifacts = sqliteTable(
  "artifacts",
  {
    id: id(),
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    kind: text({ enum: ["document", "table", "chart", "html"] }).notNull(),
    title: text().notNull(),
    content: text().notNull(),
    /** The owner has changed the content since the bot made it. */
    edited: integer({ mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    index("artifacts_thread").on(table.threadId),
    // Deleting a chat looks for what belongs to each of its messages.
    index("artifacts_message").on(table.messageId),
  ],
);

export const secrets = sqliteTable("secrets", {
  id: id(),
  name: text().notNull().unique(),
  sealed: blob({ mode: "buffer" }).notNull(),
  updatedAt: createdAt(),
});

/** An MCP server or an imported API that the owner added. Keys and sign-ins are in the vault. */
export const toolSources = sqliteTable("tool_sources", {
  id: id(),
  /** Starts the names of its tools, so it has only small letters, digits and "_". */
  name: text().notNull().unique(),
  kind: text({ enum: ["mcp", "program", "openapi", "builtin", "claude"] }).notNull(),
  /** The address of a server, the program's name in the allowlist file, our own part, or an app of the catalog. */
  target: text().notNull(),
  /** The description of an imported API, as the owner gave it. */
  description: text().notNull().default(""),
  createdAt: createdAt(),
});

/** What each source offered when we last asked, and what the owner decided about it. */
export const tools = sqliteTable(
  "tools",
  {
    sourceId: text()
      .notNull()
      .references(() => toolSources.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text().notNull(),
    inputSchema: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    changes: integer({ mode: "boolean" }).notNull(),
    /** Changes with the tool itself. A decision holds only for the tool the owner looked at. */
    fingerprint: text().notNull(),
    rule: text({ enum: ["ask", "allow", "off"] })
      .notNull()
      .default("ask"),
  },
  (table) => [primaryKey({ columns: [table.sourceId, table.name] })],
);

export const botToolSources = sqliteTable(
  "bot_tool_sources",
  {
    botId: text()
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    sourceId: text()
      .notNull()
      .references(() => toolSources.id, { onDelete: "cascade" }),
    /** Tools that only this bot may use without asking, each with the fingerprint it had then. */
    allowed: text({ mode: "json" }).$type<Record<string, string>>().notNull().default({}),
  },
  (table) => [primaryKey({ columns: [table.botId, table.sourceId] })],
);

/** One exact action that waits for the owner. Its arguments never change after it is saved. */
export const approvals = sqliteTable(
  "approvals",
  {
    id: id(),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    threadId: text()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    botId: text().references(() => bots.id, { onDelete: "set null" }),
    sourceId: text().references(() => toolSources.id, { onDelete: "set null" }),
    source: text().notNull(),
    tool: text().notNull(),
    fingerprint: text().notNull(),
    input: text({ mode: "json" }).$type<Record<string, unknown>>().notNull(),
    /** "unknown" means that it was started and may have happened. It is never started again. */
    status: text({
      enum: ["waiting", "running", "done", "failed", "unknown", "declined", "expired"],
    })
      .notNull()
      .default("waiting"),
    result: text().notNull().default(""),
    /** What the things it acts on looked like when it was asked. Null: that could not be seen. */
    seen: text({ mode: "json" }).$type<Record<string, string>>(),
    expiresAt: integer().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("approvals_message").on(table.messageId),
    index("approvals_status").on(table.status, table.expiresAt),
    index("approvals_thread").on(table.threadId),
  ],
);

/** Limits in the owner's own words. Without a bot, a rule is for all of them. */
export const ownerRules = sqliteTable(
  "owner_rules",
  {
    id: id(),
    botId: text().references(() => bots.id, { onDelete: "cascade" }),
    text: text().notNull(),
    rule: text({ mode: "json" }).$type<OwnerRule>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("owner_rules_bot").on(table.botId)],
);

/**
 * What bots did or tried to do. It holds no arguments and no content, and outlives its chat. What a
 * card said is in the approval it points to, and is gone when the owner deletes the chat.
 */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    at: createdAt(),
    bot: text().notNull(),
    source: text().notNull(),
    tool: text().notNull(),
    decision: text({
      enum: ["allowed", "auto", "asked", "approved", "declined", "blocked"],
    }).notNull(),
    /** Who decided: a rule, or the owner and where they answered. */
    by: text().notNull(),
    result: text({ enum: ["none", "started", "done", "failed", "unknown"] }).notNull(),
    approvalId: text().references(() => approvals.id, { onDelete: "set null" }),
    /** Of what the owner answered: the same action always has the same one. */
    hash: text(),
  },
  (table) => [index("audit_log_at").on(table.at), index("audit_log_approval").on(table.approvalId)],
);

/** What an action was asked to do, for the owner to check. It goes with the chat, unlike the log. */
export const auditWords = sqliteTable(
  "audit_words",
  {
    auditId: integer()
      .primaryKey()
      .references(() => auditLog.id, { onDelete: "cascade" }),
    messageId: integer()
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    text: text().notNull(),
  },
  (table) => [index("audit_words_message").on(table.messageId)],
);

export type ScheduleRule =
  | { repeat: "once"; date: string; time: string }
  | { repeat: "weekly"; days: number[]; time: string; until?: string | undefined }
  | { repeat: "monthly"; day: number; time: string; until?: string | undefined }
  | { repeat: "hours"; every: number; until?: string | undefined };

export const schedules = sqliteTable("schedules", {
  id: id(),
  botId: text()
    .notNull()
    .references(() => bots.id, { onDelete: "cascade" }),
  /** Where its runs are written. Made again when the owner deleted that chat. */
  threadId: text().references(() => threads.id, { onDelete: "set null" }),
  title: text().notNull(),
  task: text().notNull(),
  rule: text({ mode: "json" }).$type<ScheduleRule>().notNull(),
  /** The owner's time zone, because a server may be somewhere else. */
  zone: text().notNull(),
  /** Null when it is paused or over. */
  nextAt: integer(),
  createdAt: createdAt(),
});

export const scheduleRuns = sqliteTable(
  "schedule_runs",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    scheduleId: text()
      .notNull()
      .references(() => schedules.id, { onDelete: "cascade" }),
    at: createdAt(),
    /** The bot's reply. Null when nothing ran. */
    messageId: integer().references(() => messages.id, { onDelete: "set null" }),
    outcome: text({ enum: ["ran", "missed", "busy"] }).notNull(),
  },
  (table) => [
    index("schedule_runs_schedule").on(table.scheduleId, table.id),
    index("schedule_runs_message").on(table.messageId),
  ],
);

/** Work that something outside starts: news in an app, a page or a folder, or a call to its address. */
export const triggers = sqliteTable("triggers", {
  id: id(),
  botId: text()
    .notNull()
    .references(() => bots.id, { onDelete: "cascade" }),
  /** Its own chat, so that outside text does not mix into the owner's. */
  threadId: text().references(() => threads.id, { onDelete: "set null" }),
  title: text().notNull(),
  task: text().notNull(),
  kind: text({
    enum: ["webhook", "email", "calendar", "slack", "github", "page", "folder"],
  }).notNull(),
  /** A webhook's key is shown once. Only its hash is kept. */
  secretHash: text(),
  /**
   * The Composio account of an app, and what to look for: a search, the minutes before an event, the
   * address of a page or the path of a folder.
   */
  account: text(),
  query: text().notNull().default(""),
  /** Words, one of which what arrived must hold. Empty: everything goes on. */
  only: text().notNull().default(""),
  /** The bots that go on after the first, each with what to do. */
  steps: text({ mode: "json" }).$type<{ botId: string; task: string }[]>().notNull().default([]),
  /** What was there already. Null until the first look, which starts nothing. */
  seen: text({ mode: "json" }).$type<string[]>(),
  /** Why the last look failed. */
  problem: text(),
  on: integer({ mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
});

export const triggerRuns = sqliteTable(
  "trigger_runs",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    triggerId: text()
      .notNull()
      .references(() => triggers.id, { onDelete: "cascade" }),
    at: createdAt(),
    /** Which step of the flow it is at. */
    step: integer().notNull().default(0),
    messageId: integer().references(() => messages.id, { onDelete: "set null" }),
  },
  (table) => [
    index("trigger_runs_trigger").on(table.triggerId, table.id),
    index("trigger_runs_message").on(table.messageId),
  ],
);

/** A bot at Telegram. Its token is in the vault. */
export const telegramBots = sqliteTable("telegram_bots", {
  id: id(),
  /** Null: one Telegram bot for all, and the owner picks who answers. */
  botId: text().references(() => bots.id, { onDelete: "cascade" }),
  username: text().notNull(),
  /** Everything before this was handled. Saved together with the message it brought. */
  offset: integer().notNull().default(0),
  createdAt: createdAt(),
});

export const telegramUsers = sqliteTable("telegram_users", {
  /** The number Telegram gives a person. Names can be changed and copied, this cannot. */
  userId: integer().primaryKey(),
  name: text().notNull().default(""),
});

export const telegramChats = sqliteTable(
  "telegram_chats",
  {
    telegramBotId: text()
      .notNull()
      .references(() => telegramBots.id, { onDelete: "cascade" }),
    chatId: integer().notNull(),
    threadId: text().references(() => threads.id, { onDelete: "set null" }),
  },
  (table) => [primaryKey({ columns: [table.telegramBotId, table.chatId] })],
);

/** What was sent to Telegram, so that nothing is sent twice. */
export const telegramSent = sqliteTable(
  "telegram_sent",
  {
    telegramBotId: text()
      .notNull()
      .references(() => telegramBots.id, { onDelete: "cascade" }),
    chatId: integer().notNull(),
    /** A message or an approval. */
    item: text().notNull(),
    /** Telegram's own number of it, to change it later. */
    sentId: integer(),
  },
  (table) => [primaryKey({ columns: [table.telegramBotId, table.chatId, table.item] })],
);

export const meetings = sqliteTable("meetings", {
  id: id(),
  botId: text().references(() => bots.id, { onDelete: "set null" }),
  threadId: text().references(() => threads.id, { onDelete: "set null" }),
  /** The chat the bot was sent from. The notes belong there. */
  askedIn: text().references(() => threads.id, { onDelete: "set null" }),
  title: text().notNull(),
  url: text().notNull(),
  startsAt: integer().notNull(),
  /** Answers out loud when somebody says its name. */
  speaks: integer({ mode: "boolean" }).notNull().default(false),
  /** What the owner wrote for the bot to attend with. With one, it speaks for the owner. */
  brief: text().notNull().default(""),
  status: text({ enum: ["planned", "joining", "waiting", "live", "ended", "failed", "missed"] })
    .notNull()
    .default("planned"),
  problem: text().notNull().default(""),
  transcript: text({ mode: "json" })
    .$type<{ at: number; from: string; text: string }[]>()
    .notNull()
    .default([]),
  createdAt: createdAt(),
});

/** A folder of the owner's work. Its bots read the map, never the folder. */
export const projects = sqliteTable("projects", {
  id: id(),
  name: text().notNull(),
  path: text().notNull(),
  botIds: text("bot_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  map: text().notNull().default(""),
  /** The commit the map was made at. */
  head: text().notNull().default(""),
  builtAt: integer("built_at").notNull().default(0),
  problem: text().notNull().default(""),
  createdAt: createdAt(),
});

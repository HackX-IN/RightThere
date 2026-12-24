import { sql } from "drizzle-orm";
import { blob, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

const now = sql`(unixepoch() * 1000)`;
const createdAt = () => integer().notNull().default(now);
const id = () =>
  text()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

export const bots = sqliteTable("bots", {
  id: id(),
  name: text().notNull(),
  /** The name in lower case, because mentions ignore case. */
  nameKey: text().notNull().unique(),
  avatar: text().notNull().default(""),
  role: text().notNull().default(""),
  engine: text().notNull(),
  model: text().notNull(),
  createdAt: createdAt(),
});

export const threads = sqliteTable("threads", {
  id: id(),
  title: text().notNull(),
  kind: text({ enum: ["direct", "group"] }).notNull(),
  /** Stands in for every message up to and including `summarizedTo`. */
  summary: text().notNull().default(""),
  summarizedTo: integer().notNull().default(0),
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
    /** How many bots in a row have replied without the owner. */
    hop: integer().notNull().default(0),
    attempts: integer().notNull().default(0),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [index("messages_thread").on(table.threadId, table.id)],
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
    createdAt: createdAt(),
  },
  (table) => [index("artifacts_thread").on(table.threadId)],
);

export const secrets = sqliteTable("secrets", {
  id: id(),
  name: text().notNull().unique(),
  sealed: blob({ mode: "buffer" }).notNull(),
  updatedAt: createdAt(),
});

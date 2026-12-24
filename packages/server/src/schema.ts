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

/** An MCP server or an imported API that the owner added. Keys and sign-ins are in the vault. */
export const toolSources = sqliteTable("tool_sources", {
  id: id(),
  /** Starts the names of its tools, so it has only small letters, digits and "_". */
  name: text().notNull().unique(),
  kind: text({ enum: ["mcp", "program", "openapi"] }).notNull(),
  /** The address of a server, or the program's name in the allowlist file. */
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
    expiresAt: integer().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("approvals_message").on(table.messageId)],
);

/** What bots did or tried to do. It holds no arguments and no content, and outlives its chat. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    at: createdAt(),
    bot: text().notNull(),
    source: text().notNull(),
    tool: text().notNull(),
    decision: text({ enum: ["allowed", "asked", "approved", "declined", "blocked"] }).notNull(),
    /** Who decided: a rule, or the owner and where they answered. */
    by: text().notNull(),
    result: text({ enum: ["none", "started", "done", "failed", "unknown"] }).notNull(),
  },
  (table) => [index("audit_log_at").on(table.at)],
);

import { ORPCError } from "@orpc/server";
import { EngineError } from "@rightthere/llm";
import { and, asc, desc, eq, gt, inArray, lt, max, sql } from "drizzle-orm";
import { z } from "zod";
import { editArtifact } from "./artifact-edit.ts";
import { createBackup, MAX_BACKUP_BYTES, restoreBackup } from "./backup.ts";
import { filesOf, readFiles } from "./files.ts";
import { draftSkill, learnedFrom, openDrafts, settleDraft } from "./learned.ts";
import { addDocuments, documentsOf } from "./library.ts";
import { readMeasured, toolNote } from "./measured.ts";
import { ownerRoutes, usageRoutes } from "./owner.ts";
import { KEYS, LOCAL_ADDRESS, localAddress } from "./providers.ts";
import { base, id, requireRow, type Services } from "./rpc.ts";
import {
  approvals,
  artifacts,
  botDocuments,
  botSkills,
  bots,
  botToolSources,
  memories,
  messageFiles,
  messages,
  skills,
  threadBots,
  threads,
  toolSources,
} from "./schema.ts";
import { aboutThread } from "./thread-about.ts";
import { approvalRoutes, auditRoutes, ruleRoutes, toolRoutes } from "./tool-router.ts";
import { GIVEN } from "./toolbox.ts";
import { visible } from "./visible.ts";
import { readVoice, writeDown } from "./voice-message.ts";
import { meetingRoutes, voiceRoutes } from "./voice-router.ts";
import {
  browserRoutes,
  diagnosticsRoutes,
  projectRoutes,
  scheduleRoutes,
  telegramRoutes,
  triggerRoutes,
} from "./work-router.ts";

const PAGE = 50;
const MEASURED = readMeasured();
const FOUND = 8;

/** One line of text with the words in it, or nothing when they are not there. */
function around(text: string, query: string): string | undefined {
  const has = (line: string) => line.toLowerCase().includes(query.toLowerCase());
  // Without the signs of Markdown, unless the owner looks for one of them.
  const plain = text.replace(/[*`#|]+/g, "").replace(/\s+/g, " ");
  const line = has(plain) ? plain : text.replace(/\s+/g, " ");
  const at = line.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return undefined;
  const from = at < 40 ? 0 : line.lastIndexOf(" ", at - 24) + 1;
  return `${from > 0 ? "…" : ""}${line.slice(from, from + 200)}`;
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(40)
  // Names go into prompts and mentions, so they cannot hold markup or line breaks.
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]*$/u, "Use letters, numbers, spaces and . _ ' -");
// Prompts use these names for the owner and for notes of the app, so no bot may pass as either.
const RESERVED = ["owner", "rightthere"];
const botName = name.refine(
  (value) => !RESERVED.includes(value.toLowerCase()),
  "This name is reserved.",
);
const model = z.string().regex(/^[\w.:/-]{1,100}$/);
const botFields = z.object({
  name: botName,
  avatar: z.string().max(200),
  role: z.string().trim().max(8000),
  engine: z.string().max(40),
  model,
  effort: z
    .string()
    .regex(/^[a-z]{1,20}$/)
    .nullable(),
  screenModel: model.nullable(),
});
const skillFields = z.object({
  name,
  description: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(8000),
});
const passphrase = z.string().min(12).max(1000);

export const router = {
  engines: {
    status: base.handler(async ({ context, signal }) =>
      Promise.all(
        Object.entries(context.engines).map(async ([engine, { status }]) => ({
          engine,
          ...(await status.call(context.engines[engine], signal)),
        })),
      ),
    ),
    models: base
      .input(z.object({ engine: z.string().max(64) }))
      .handler(async ({ context, input, signal }) => {
        requireEngine(context, input.engine);
        try {
          const models = (await context.engines[input.engine]?.models(signal)) ?? [];
          return models.map((model) => ({
            ...model,
            tools: toolNote(MEASURED, input.engine, model),
          }));
        } catch (error) {
          signal?.throwIfAborted();
          throw new ORPCError("CONFLICT", {
            message: error instanceof EngineError ? error.message : "Could not load the models.",
          });
        }
      }),
    /** Saves the key of an optional provider. It can be replaced or removed, never read back. */
    connect: base
      .input(
        z.object({
          engine: z.string().max(64),
          key: z
            .string()
            .trim()
            .max(1000)
            .regex(/^[!-~]*$/, "This key has characters no key has."),
          address: z.string().trim().max(500).optional(),
        }),
      )
      .handler(({ context: { vault, events }, input: { engine, key, address } }) => {
        const name = Object.hasOwn(KEYS, engine) ? KEYS[engine] : undefined;
        if (!name) throw new ORPCError("BAD_REQUEST", { message: "Unknown model provider." });
        if (engine === "local") {
          const checked = localAddress(address ?? "");
          if (!checked) {
            throw new ORPCError("CONFLICT", {
              message: "Use an https address, or http on this computer or your own network.",
            });
          }
          // A key saved for one server must never reach another.
          vault.delete(name);
          vault.set(LOCAL_ADDRESS, checked);
        } else if (!key) {
          throw new ORPCError("BAD_REQUEST", { message: "Enter the key." });
        }
        if (key) vault.set(name, key);
        events.changed();
      }),
    disconnect: base
      .input(z.object({ engine: z.string().max(64) }))
      .handler(({ context: { vault, events }, input: { engine } }) => {
        const name = Object.hasOwn(KEYS, engine) ? KEYS[engine] : undefined;
        if (!name) throw new ORPCError("BAD_REQUEST", { message: "Unknown model provider." });
        vault.delete(name);
        if (engine === "local") vault.delete(LOCAL_ADDRESS);
        events.changed();
      }),
  },

  bots: {
    list: base.handler(({ context: { db } }) => {
      const links = db.select().from(botSkills).all();
      const onScreen = db
        .select({ botId: botToolSources.botId })
        .from(botToolSources)
        .innerJoin(toolSources, eq(toolSources.id, botToolSources.sourceId))
        .where(and(eq(toolSources.kind, "builtin"), eq(toolSources.target, "screen")))
        .all();
      return db
        .select()
        .from(bots)
        .orderBy(asc(bots.createdAt))
        .all()
        .map(({ nameKey: _, ...bot }) => ({
          ...bot,
          usesScreen: onScreen.some(({ botId }) => botId === bot.id),
          skillIds: links.filter((link) => link.botId === bot.id).map((link) => link.skillId),
        }));
    }),
    create: base
      .input(botFields.partial({ avatar: true, role: true, effort: true, screenModel: true }))
      .handler(({ context, input }) => {
        requireEngine(context, input.engine);
        const { db, events } = context;
        const bot = db
          .insert(bots)
          .values({ ...input, permission: "smart", nameKey: input.name.toLowerCase() })
          .returning({ id: bots.id })
          .get();
        for (const { id: sourceId } of db
          .select()
          .from(toolSources)
          .where(eq(toolSources.kind, "builtin"))
          .all()
          .filter(({ target }) => !GIVEN.has(target))) {
          db.insert(botToolSources).values({ botId: bot.id, sourceId }).run();
        }
        events.changed();
        return bot;
      }),
    update: base
      .input(botFields.partial().extend({ id, skillIds: z.array(id).max(20).optional() }))
      .handler(({ context, input }) => {
        const { id: botId, skillIds, ...fields } = input;
        if (fields.engine) requireEngine(context, fields.engine);
        // Another model may not know the effort that was chosen for the one before.
        if (fields.model && fields.effort === undefined) fields.effort = null;
        context.db.transaction((tx) => {
          const bot = requireRow(tx.select().from(bots).where(eq(bots.id, botId)).get());
          // Another provider does not have that model.
          if (fields.engine && fields.engine !== bot.engine) fields.screenModel ??= null;
          const values = { ...fields, ...(fields.name && { nameKey: fields.name.toLowerCase() }) };
          if (Object.keys(values).length > 0) {
            tx.update(bots).set(values).where(eq(bots.id, botId)).run();
          }
          if (skillIds) {
            tx.delete(botSkills).where(eq(botSkills.botId, botId)).run();
            for (const skillId of new Set(skillIds)) {
              requireRow(tx.select().from(skills).where(eq(skills.id, skillId)).get());
              tx.insert(botSkills).values({ botId, skillId }).run();
            }
          }
        });
        context.events.changed();
      }),
    /** "ask": every tool call waits. "auto": the rules of each tool. "smart": Auto, see `auto.ts`. */
    setPermission: base
      .input(z.object({ id, permission: z.enum(["ask", "auto", "smart"]) }))
      .handler(({ context: { db, events }, input: { id: botId, permission } }) => {
        const changed = db.update(bots).set({ permission }).where(eq(bots.id, botId)).run();
        if (!changed.changes) throw new ORPCError("NOT_FOUND");
        events.changed();
      }),
    /** Programs that this bot may never look at or use, on top of those that no bot may. */
    setNever: base
      .input(
        z.object({
          id,
          programs: z
            .array(
              z.object({
                name: z
                  .string()
                  .trim()
                  .max(100)
                  // It is told to the bot, so it stays on one line, and something has to be left to match.
                  .regex(
                    /^[^\p{C}\p{Zl}\p{Zp}]*[\p{L}\p{N}][^\p{C}\p{Zl}\p{Zp}]*$/u,
                    "Give the name of a program.",
                  ),
                id: z.string().max(500).optional(),
              }),
            )
            .max(100),
        }),
      )
      .handler(({ context: { db, events }, input: { id: botId, programs } }) => {
        const never = [...new Map(programs.map((one) => [one.name.toLowerCase(), one])).values()];
        const changed = db.update(bots).set({ never }).where(eq(bots.id, botId)).run();
        if (!changed.changes) throw new ORPCError("NOT_FOUND");
        events.changed();
      }),
    /** Copies the settings, skills, tools and memory, but no chats. */
    duplicate: base
      .input(z.object({ id, name: botName }))
      .handler(({ context: { db, events }, input }) => {
        const copyId = crypto.randomUUID();
        db.transaction((tx) => {
          const bot = requireRow(tx.select().from(bots).where(eq(bots.id, input.id)).get());
          const { createdAt: _, ...settings } = bot;
          tx.insert(bots)
            .values({
              ...settings,
              id: copyId,
              name: input.name,
              nameKey: input.name.toLowerCase(),
            })
            .run();
          for (const link of tx.select().from(botSkills).where(eq(botSkills.botId, bot.id)).all()) {
            tx.insert(botSkills)
              .values({ ...link, botId: copyId })
              .run();
          }
          for (const { sourceId } of tx
            .select()
            .from(botToolSources)
            .where(eq(botToolSources.botId, bot.id))
            .all()) {
            tx.insert(botToolSources).values({ sourceId, botId: copyId }).run();
          }
          for (const { text } of tx
            .select()
            .from(memories)
            .where(eq(memories.botId, bot.id))
            .all()) {
            tx.insert(memories).values({ botId: copyId, text }).run();
          }
          for (const { id: _id, ...document } of tx
            .select()
            .from(botDocuments)
            .where(eq(botDocuments.botId, bot.id))
            .all()) {
            tx.insert(botDocuments)
              .values({ ...document, botId: copyId })
              .run();
          }
        });
        events.changed();
        return { id: copyId };
      }),
    /** Its messages stay readable. Chats that would have no bot left are deleted with it. */
    delete: base.input(z.object({ id })).handler(async ({ context, input }) => {
      const { db, chat, events, browser } = context;
      const joined = db
        .select({ threadId: threadBots.threadId })
        .from(threadBots)
        .where(eq(threadBots.botId, input.id))
        .all();
      for (const { threadId } of joined) chat.stop(threadId);
      db.transaction((tx) => {
        tx.delete(bots).where(eq(bots.id, input.id)).run();
        for (const { threadId } of joined) {
          if (!tx.select().from(threadBots).where(eq(threadBots.threadId, threadId)).get()) {
            tx.delete(threads).where(eq(threads.id, threadId)).run();
          }
        }
      });
      events.changed();
      const left = db.select({ id: bots.id }).from(bots).all();
      // What cannot be removed now is removed at the next start.
      await browser?.keepOnly(left.map((bot) => bot.id)).catch(() => {});
    }),
  },

  threads: {
    about: base
      .input(z.object({ id }))
      .handler(({ context: { db }, input }) => aboutThread(db, input.id)),
    /** The owner looks at this chat, so the services its bots use are made ready. */
    opened: base.input(z.object({ id })).handler(({ context: { db, toolbox }, input }) => {
      const members = db.select().from(threadBots).where(eq(threadBots.threadId, input.id)).all();
      toolbox.warm(members.map(({ botId }) => botId));
    }),
    list: base.handler(({ context: { db } }) => {
      const members = db.select().from(threadBots).orderBy(threadBots.position).all();
      const newest = db
        .select({ id: max(messages.id) })
        .from(messages)
        .groupBy(messages.threadId);
      const last = new Map(
        db
          .select({
            id: messages.id,
            threadId: messages.threadId,
            author: messages.author,
            authorName: messages.authorName,
            status: messages.status,
            preview: sql<string>`substr(${messages.text}, 1, 200)`,
            files: db.$count(messageFiles, eq(messageFiles.messageId, messages.id)),
          })
          .from(messages)
          .where(inArray(messages.id, newest))
          .all()
          .map(({ threadId, ...message }) => [threadId, message]),
      );
      const asked = db
        .select({ id: approvals.id, threadId: messages.threadId })
        .from(approvals)
        .innerJoin(messages, eq(messages.id, approvals.messageId))
        .where(and(eq(approvals.status, "waiting"), gt(approvals.expiresAt, Date.now())))
        .all();
      const asks = Map.groupBy(asked, ({ threadId }) => threadId);
      return db
        .select()
        .from(threads)
        .orderBy(desc(threads.updatedAt))
        .all()
        .map(({ summarizedTo: _, ...thread }) => ({
          ...thread,
          /** An action in this chat needs the owner's answer. */
          waiting: asks.has(thread.id),
          /** Those actions, so that the app can tell a new one from one it already showed. */
          asks: asks.get(thread.id)?.map(({ id }) => id) ?? [],
          botIds: members.filter((row) => row.threadId === thread.id).map((row) => row.botId),
          last: last.get(thread.id) ?? null,
        }));
    }),
    /** One bot makes a direct chat, several make a group. */
    create: base
      .input(
        z.object({
          title: z.string().trim().min(1).max(120),
          botIds: z.array(id).min(1).max(8),
        }),
      )
      .handler(({ context: { db, events }, input }) => {
        const botIds = [...new Set(input.botIds)];
        const thread = db.transaction((tx) => {
          const known = tx.select().from(bots).where(inArray(bots.id, botIds)).all();
          if (known.length !== botIds.length) throw new ORPCError("NOT_FOUND");
          const created = tx
            .insert(threads)
            .values({ title: input.title, kind: botIds.length > 1 ? "group" : "direct" })
            .returning({ id: threads.id })
            .get();
          for (const [position, botId] of botIds.entries()) {
            tx.insert(threadBots).values({ threadId: created.id, botId, position }).run();
          }
          return created;
        });
        events.changed();
        return thread;
      }),
    rename: base
      .input(z.object({ id, title: z.string().trim().min(1).max(120) }))
      .handler(({ context: { db, events }, input }) => {
        db.update(threads).set({ title: input.title }).where(eq(threads.id, input.id)).run();
        events.changed(input.id);
      }),
    /** The owner can correct what the bots remember of the older part of a chat. */
    setSummary: base
      .input(z.object({ id, summary: z.string().trim().max(8000) }))
      .handler(({ context: { db, events }, input }) => {
        db.update(threads).set({ summary: input.summary }).where(eq(threads.id, input.id)).run();
        events.changed(input.id);
      }),
    delete: base.input(z.object({ id })).handler(({ context: { db, chat, events }, input }) => {
      chat.stop(input.id);
      db.delete(threads).where(eq(threads.id, input.id)).run();
      events.changed();
    }),
  },

  messages: {
    /** The owner opened a chat or began to type in it, so the next reply is readied. */
    prepare: base
      .input(z.object({ threadId: z.uuid(), typing: z.boolean().optional() }))
      .handler(({ context: { chat }, input }) =>
        chat.prepareReply(input.threadId, "app", input.typing),
      ),
    /** The newest messages with these words, each with the text around them. */
    search: base
      .input(z.object({ query: z.string().trim().min(2).max(200) }))
      .handler(({ context: { db }, input: { query } }) =>
        db
          .select()
          .from(messages)
          // Not a pattern: a percent sign or an underscore in the words means itself.
          .where(sql`instr(lower(${messages.text}), lower(${query})) > 0`)
          .orderBy(desc(messages.id))
          .limit(FOUND * 3)
          .all()
          .flatMap(({ id, threadId, author, authorName, text, createdAt }) => {
            const excerpt = around(text, query);
            return excerpt ? [{ id, threadId, author, authorName, excerpt, createdAt }] : [];
          })
          .slice(0, FOUND),
      ),
    /** Newest page first in time, oldest message first within the page. */
    list: base
      .input(z.object({ threadId: id, before: z.int().positive().optional() }))
      .handler(({ context: { db, toolbox }, input }) => {
        toolbox.expire();
        const rows = db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.threadId, input.threadId),
              input.before ? lt(messages.id, input.before) : undefined,
            ),
          )
          .orderBy(desc(messages.id))
          .limit(PAGE + 1)
          .all();
        const page = rows.slice(0, PAGE).reverse();
        const shown = page.map((row) => row.id);
        const actions = toolbox.forMessages(shown);
        const files = filesOf(db, shown);
        const noted = page.flatMap((row) => row.memories.flatMap((one) => one.id ?? []));
        const kept = new Set(
          db
            .select({ id: memories.id })
            .from(memories)
            .where(inArray(memories.id, noted))
            .all()
            .map((row) => row.id),
        );
        const newest = page.at(-1)?.id;
        return {
          messages: page.map((row) => ({
            ...row,
            // Only the newest reply shows it, and finding out takes several questions.
            learned:
              !input.before && row.id === newest && row.author === "bot"
                ? learnedFrom(db, row)
                : { offer: false, drafts: [] },
            memories: row.memories.map((one) => ({
              ...one,
              state: !one.id
                ? ("full" as const)
                : kept.has(one.id)
                  ? ("saved" as const)
                  : ("removed" as const),
            })),
            files: files
              .filter((file) => file.messageId === row.id)
              .map(({ id, name, type, size }) => ({ id, name, type: type as string, size })),
            actions: actions
              .filter((action) => action.messageId === row.id)
              .map(
                ({ id, source, tool, input, status, seen, createdAt, expiresAt, messageId }) => ({
                  id,
                  source,
                  tool,
                  /** The owner can allow the whole program until they write again. */
                  forProgram:
                    status === "waiting" &&
                    toolbox.offersProgram({ source, tool, input, messageId }),
                  // Only for the eyes of the owner. What runs is the saved original.
                  input: visible(input),
                  status,
                  askedAt: createdAt,
                  /** Approving first checks that what it is about has not changed. */
                  checked: seen !== null,
                  expiresAt,
                }),
              ),
          })),
          hasMore: rows.length > PAGE,
        };
      }),
    send: base
      .input(
        z
          .object({
            threadId: id,
            text: z.string().trim().max(32_000),
            files: z.array(z.instanceof(File)).optional(),
          })
          .refine(({ text, files }) => text || files?.length, "Write something or add a file."),
      )
      .handler(async ({ context: { chat }, input }) =>
        chat.send(input.threadId, input.text, "app", await readFiles(input.files ?? [])),
      ),
    /** What the owner said. It is written down here, and the bots get only the words. */
    sendVoice: base
      .input(z.object({ threadId: id, audio: z.instanceof(File) }))
      .handler(async ({ context: { chat, ears }, input, signal }) => {
        const voice = await readVoice(input.audio);
        chat.send(input.threadId, await writeDown(voice, ears, signal), "app", [voice]);
      }),
    /** One photo, PDF or voice message. */
    file: base.input(z.object({ id })).handler(({ context: { db }, input }) => {
      const file = requireRow(
        db.select().from(messageFiles).where(eq(messageFiles.id, input.id)).get(),
      );
      return new File([new Uint8Array(file.data)], file.name, { type: file.type });
    }),
    edit: base
      .input(z.object({ id: z.int().positive(), text: z.string().trim().min(1).max(32_000) }))
      .handler(({ context: { chat }, input }) => chat.edit(input.id, input.text)),
    retry: base
      .input(z.object({ id: z.int().positive() }))
      .handler(({ context: { chat }, input }) => chat.retry(input.id)),
    /** Without a thread, stops everything. */
    stop: base
      .input(z.object({ threadId: id.optional() }))
      .handler(({ context: { chat }, input }) => chat.stop(input.threadId)),
  },

  /** Who has the mouse and the keyboard right now. The policy gate has no say in these. */
  control: {
    state: base.handler(({ context: { control } }) => control?.state() ?? null),
    resume: base
      .input(z.object({ threadId: id }))
      .handler(({ context: { control }, input }) => control?.resume(input.threadId)),
    stop: base
      .input(z.object({ threadId: id }))
      .handler(({ context: { control }, input }) => control?.stop(input.threadId)),
  },

  /** What running tools want to know from the owner. */
  questions: {
    list: base.handler(({ context: { toolbox } }) => toolbox.questions.list()),
    answer: base
      .input(
        z.object({
          id,
          /** Null: the owner does not want to answer. */
          values: z
            .record(
              z.string().max(100),
              z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string()).max(50)]),
            )
            .nullable(),
        }),
      )
      .handler(({ context: { toolbox }, input }) => toolbox.answerQuestion(input.id, input.values)),
  },

  documents: {
    list: base
      .input(z.object({ botId: id }))
      .handler(({ context: { db }, input }) => documentsOf(db, input.botId)),
    add: base
      .input(z.object({ botId: id, files: z.array(z.instanceof(File)).min(1) }))
      .handler(async ({ context: { db, events }, input }) => {
        await addDocuments(db, input.botId, input.files);
        events.changed();
      }),
    remove: base.input(z.object({ id })).handler(({ context: { db, events }, input }) => {
      db.delete(botDocuments).where(eq(botDocuments.id, input.id)).run();
      events.changed();
    }),
  },

  memories: {
    list: base
      .input(z.object({ botId: id }))
      .handler(({ context: { db }, input }) =>
        db
          .select()
          .from(memories)
          .where(eq(memories.botId, input.botId))
          .orderBy(asc(memories.createdAt))
          .all(),
      ),
    add: base
      .input(z.object({ botId: id, text: z.string().trim().min(1).max(500) }))
      .handler(({ context: { db, events }, input }) => {
        requireRow(db.select().from(bots).where(eq(bots.id, input.botId)).get());
        const memory = db.insert(memories).values(input).returning({ id: memories.id }).get();
        events.changed();
        return memory;
      }),
    update: base
      .input(z.object({ id, text: z.string().trim().min(1).max(500) }))
      .handler(({ context: { db, events }, input }) => {
        db.update(memories).set({ text: input.text }).where(eq(memories.id, input.id)).run();
        events.changed();
      }),
    delete: base.input(z.object({ id })).handler(({ context: { db, events }, input }) => {
      db.delete(memories).where(eq(memories.id, input.id)).run();
      events.changed();
    }),
  },

  skills: {
    list: base.handler(({ context: { db } }) =>
      db.select().from(skills).orderBy(asc(skills.name)).all(),
    ),
    save: base
      .input(skillFields.extend({ id: id.optional() }))
      .handler(({ context: { db, events }, input }) => {
        const { id: skillId = crypto.randomUUID(), ...fields } = input;
        db.insert(skills)
          .values({ id: skillId, ...fields })
          .onConflictDoUpdate({ target: skills.id, set: fields })
          .run();
        events.changed();
        return { id: skillId };
      }),
    /** What bots suggest. Nothing of it reaches a bot before the owner saves it. */
    drafts: base.handler(({ context: { db } }) => openDrafts(db)),
    /** Asks the bot's model to write down how a reply was done. Uses the owner's plan. */
    draft: base
      .input(z.object({ messageId: z.int().positive() }))
      .handler(async ({ context: { db, chat, events }, input }) => {
        const draft = await draftSkill(db, input.messageId, (...ask) => chat.quick(...ask));
        events.changed();
        return draft;
      }),
    /** Without fields, the suggestion is thrown away. */
    settle: base
      .input(z.object({ id, fields: skillFields.nullable() }))
      .handler(({ context: { db, events }, input }) => {
        settleDraft(db, input.id, input.fields);
        events.changed();
      }),
    delete: base.input(z.object({ id })).handler(({ context: { db, events }, input }) => {
      db.delete(skills).where(eq(skills.id, input.id)).run();
      events.changed();
    }),
  },

  artifacts: {
    edit: base
      .input(z.object({ id, content: z.string().max(1_000_000) }))
      .handler(({ context: { db, events }, input }) => {
        editArtifact(db, input.id, input.content);
        events.changed();
      }),
    list: base
      .input(z.object({ threadId: id }))
      .handler(({ context: { db }, input }) =>
        db
          .select()
          .from(artifacts)
          .where(eq(artifacts.threadId, input.threadId))
          .orderBy(desc(artifacts.createdAt))
          .all(),
      ),
    delete: base.input(z.object({ id })).handler(({ context: { db, events }, input }) => {
      db.delete(artifacts).where(eq(artifacts.id, input.id)).run();
      events.changed();
    }),
  },

  /** There is no way to read a value back, on purpose. */
  secrets: {
    lock: base.handler(({ context: { vaultLock } }) => vaultLock?.state ?? "open"),
    /** Asks the system again, which may ask the owner. Not waited for. */
    unlock: base.handler(({ context: { vaultLock } }) => {
      void vaultLock?.open();
    }),
    names: base.handler(({ context: { vault } }) => vault.names()),
    set: base
      .input(
        z.object({
          name: z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/),
          value: z.string().min(1).max(10_000),
        }),
      )
      .handler(({ context: { vault, events }, input }) => {
        vault.set(input.name, input.value);
        events.changed();
      }),
    delete: base
      .input(z.object({ name: z.string().max(64) }))
      .handler(({ context: { vault, events }, input }) => {
        vault.delete(input.name);
        events.changed();
      }),
  },

  backup: {
    create: base
      .input(z.object({ passphrase, includeSecrets: z.boolean() }))
      .handler(async ({ context: { db, vault }, input }) => {
        const file = await createBackup(db, vault, input);
        return new File([new Uint8Array(file)], "rightthere.backup");
      }),
    restore: base
      .input(z.object({ passphrase, file: z.instanceof(File) }))
      .handler(async ({ context: { db, vault, chat, events, addBuiltins }, input }) => {
        if (input.file.size > MAX_BACKUP_BYTES) throw new ORPCError("PAYLOAD_TOO_LARGE");
        const file = Buffer.from(await input.file.arrayBuffer());
        try {
          await chat.whilePaused(async () => {
            await restoreBackup(db, vault, file, input.passphrase);
            await addBuiltins?.();
          });
        } finally {
          events.changed();
        }
      }),
  },

  tools: toolRoutes,
  approvals: approvalRoutes,
  schedules: scheduleRoutes,
  triggers: triggerRoutes,
  projects: projectRoutes,
  telegram: telegramRoutes,
  voice: voiceRoutes,
  owner: ownerRoutes,
  usage: usageRoutes,
  meetings: meetingRoutes,
  browser: browserRoutes,
  work: {
    /** What the bots of a chat are doing right now and did last. */
    list: base
      .input(z.object({ threadId: id }))
      .handler(({ context, input }) => context.toolbox.work.list(input.threadId)),
  },
  diagnostics: diagnosticsRoutes,
  audit: auditRoutes,
  rules: ruleRoutes,

  events: base.handler(({ context: { events }, signal }) => events.listen(signal)),
};

function requireEngine({ engines }: Services, engine: string): void {
  if (!Object.hasOwn(engines, engine)) {
    throw new ORPCError("BAD_REQUEST", { message: "Unknown model provider." });
  }
}

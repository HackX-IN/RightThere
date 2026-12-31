import { readFileSync, statSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { projectFields } from "./projects.ts";
import { base, id } from "./rpc.ts";
import { scheduleFields } from "./schedules.ts";
import { bots, messages, toolSources } from "./schema.ts";
import { NotStartedError } from "./tool-source.ts";
import { triggerFields } from "./triggers.ts";

export const scheduleRoutes = {
  list: base.handler(({ context: { schedules } }) => schedules.list()),
  runs: base
    .input(z.object({ id }))
    .handler(({ context: { schedules }, input }) => schedules.runs(input.id)),
  add: base
    .input(scheduleFields)
    .handler(({ context: { schedules }, input }) => ({ id: schedules.add(input) })),
  update: base
    .input(scheduleFields.extend({ id }))
    .handler(({ context: { schedules }, input: { id: which, ...fields } }) =>
      schedules.update(which, fields),
    ),
  setOn: base
    .input(z.object({ id, on: z.boolean() }))
    .handler(({ context: { schedules }, input }) => schedules.setOn(input.id, input.on)),
  runNow: base
    .input(z.object({ id }))
    .handler(({ context: { schedules }, input }) => schedules.runNow(input.id)),
  remove: base
    .input(z.object({ id }))
    .handler(({ context: { schedules }, input }) => schedules.remove(input.id)),
};

export const triggerRoutes = {
  list: base.handler(({ context: { triggers } }) => triggers.list()),
  runs: base
    .input(z.object({ id }))
    .handler(({ context: { triggers }, input }) => triggers.runs(input.id)),
  /** A webhook's address is in the answer, and nowhere afterwards. */
  add: base.input(triggerFields).handler(({ context: { triggers }, input }) => triggers.add(input)),
  update: base
    .input(triggerFields.and(z.object({ id })))
    .handler(({ context: { triggers }, input }) => triggers.update(input.id, input)),
  setOn: base
    .input(z.object({ id, on: z.boolean() }))
    .handler(({ context: { triggers }, input }) => triggers.setOn(input.id, input.on)),
  newAddress: base
    .input(z.object({ id }))
    .handler(({ context: { triggers }, input }) => triggers.newAddress(input.id)),
  tryOut: base
    .input(z.object({ id: z.uuid() }))
    .handler(({ context: { triggers }, input }) => triggers.tryOut(input.id)),
  remove: base
    .input(z.object({ id }))
    .handler(({ context: { triggers }, input }) => triggers.remove(input.id)),
};

export const projectRoutes = {
  list: base.handler(({ context: { projects } }) => projects.list()),
  add: base
    .input(projectFields)
    .handler(async ({ context: { projects }, input }) => ({ id: await projects.add(input) })),
  update: base
    .input(projectFields.and(z.object({ id })))
    .handler(({ context: { projects }, input }) => projects.update(input.id, input)),
  refresh: base
    .input(z.object({ id }))
    .handler(({ context: { projects }, input }) => projects.refresh(input.id)),
  remove: base
    .input(z.object({ id }))
    .handler(({ context: { projects }, input }) => projects.remove(input.id)),
};

export const browserRoutes = {
  /** Lets the page show a bot's browser once. */
  ticket: base.input(z.object({ id })).handler(({ context: { browserViews, db }, input }) => {
    if (!browserViews) throw new NotStartedError("The browser is not available here.");
    if (!db.select().from(bots).where(eq(bots.id, input.id)).get()) {
      throw new NotStartedError("This bot no longer exists.");
    }
    return browserViews.ticket(input.id);
  }),
};

export const telegramRoutes = {
  state: base.handler(({ context: { telegram } }) => telegram.state()),
  /** Without a bot, it is one Telegram bot for all of them. */
  add: base
    .input(
      z.object({
        token: z
          .string()
          .trim()
          .regex(/^\d{5,20}:[\w-]{30,100}$/, "This is not a token from BotFather."),
        botId: id.nullable(),
      }),
    )
    .handler(async ({ context: { telegram }, input }) => ({
      id: await telegram.add(input.token, input.botId),
    })),
  remove: base
    .input(z.object({ id }))
    .handler(({ context: { telegram }, input }) => telegram.remove(input.id)),
  allow: base
    .input(z.object({ userId: z.int().positive(), name: z.string().trim().max(60) }))
    .handler(({ context: { telegram }, input }) => telegram.allow(input.userId, input.name)),
  forbid: base
    .input(z.object({ userId: z.int().positive() }))
    .handler(({ context: { telegram }, input }) => telegram.forbid(input.userId)),
};

const { version } = JSON.parse(
  readFileSync(join(import.meta.dirname, "../package.json"), "utf8"),
) as { version: string };

/** What somebody who helps the owner needs to know. It names nobody and holds no content. */
export const diagnosticsRoutes = {
  /** Where the time of the last replies went. */
  speed: base.handler(({ context: { chat } }) => chat.speed.list()),
  read: base.handler(async ({ context, signal }) => {
    const { db, engines, dataDir, reports } = context;
    const size = (path: string) => statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    return {
      version,
      node: process.versions.node,
      system: `${process.platform} ${release()} ${process.arch}`,
      uptimeMinutes: Math.round(process.uptime() / 60),
      dataDir,
      databaseBytes: size(join(dataDir, "rightthere.db")),
      messages: db.select({ count: count() }).from(messages).get()?.count ?? 0,
      engines: await Promise.all(
        Object.entries(engines).map(async ([name, engine]) => ({
          name,
          state: await engine.status(signal).then(
            ({ state }) => state,
            () => "unknown" as const,
          ),
        })),
      ),
      tools: db
        .select({ kind: toolSources.kind, count: count() })
        .from(toolSources)
        .groupBy(toolSources.kind)
        .all(),
      reports: reports.slice(-50),
    };
  }),
};

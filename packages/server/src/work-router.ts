import { readFileSync, statSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { count } from "drizzle-orm";
import { z } from "zod";
import { base, id } from "./rpc.ts";
import { scheduleFields } from "./schedules.ts";
import { messages, toolSources } from "./schema.ts";
import { NotStartedError } from "./tool-source.ts";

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

export const browserRoutes = {
  /** Shows a bot's own browser window, for signing in to a site. */
  show: base.input(z.object({ id })).handler(({ context: { browser }, input }) => {
    if (!browser) throw new NotStartedError("The browser is not available here.");
    return browser.show(input.id);
  }),
};

const { version } = JSON.parse(
  readFileSync(join(import.meta.dirname, "../package.json"), "utf8"),
) as { version: string };

/** What somebody who helps the owner needs to know. It names nobody and holds no content. */
export const diagnosticsRoutes = {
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

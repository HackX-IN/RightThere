import { desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { base } from "./rpc.ts";
import { extraUsage, messages, schedules, settings } from "./schema.ts";

const DAY_MS = 86_400_000;

const ownerFields = z.object({
  name: z.string().trim().max(60),
  about: z.string().trim().max(2000),
});
export type Owner = z.infer<typeof ownerFields>;

/** What the owner told every bot about themselves. */
export function readOwner(db: Db): Owner {
  const row = db.select().from(settings).where(eq(settings.name, "owner")).get();
  return row ? ownerFields.parse(JSON.parse(row.value)) : { name: "", about: "" };
}

export const zone = z.string().refine((value) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}, "Unknown time zone.");

/**
 * The zone that the app reported last, because this program may run on a server elsewhere. Before
 * that, the zone of the newest schedule.
 */
export function ownerZone(db: Db): string {
  const saved = db.select().from(settings).where(eq(settings.name, "zone")).get();
  if (saved) return saved.value;
  const last = db
    .select({ zone: schedules.zone })
    .from(schedules)
    .orderBy(desc(schedules.createdAt))
    .limit(1)
    .get();
  return last?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export const ownerRoutes = {
  get: base.handler(({ context: { db } }) => readOwner(db)),
  save: base.input(ownerFields).handler(({ context: { db, events }, input }) => {
    const value = JSON.stringify(input);
    db.insert(settings)
      .values({ name: "owner", value })
      .onConflictDoUpdate({ target: settings.name, set: { value } })
      .run();
    events.changed();
  }),
  /** The app sends the zone of its device when it opens. */
  setZone: base
    .input(z.object({ zone: zone.max(64) }))
    .handler(({ context: { db }, input: { zone: value } }) => {
      db.insert(settings)
        .values({ name: "zone", value })
        .onConflictDoUpdate({ target: settings.name, set: { value } })
        .run();
    }),
};

export const usageRoutes = {
  /** Replies and tokens by bot and by day, newest day last. Summaries and meetings count as tokens. Days follow the owner's clock. */
  get: base
    .input(
      z.object({
        days: z.int().min(1).max(90),
        /** Minutes to add to the owner's time to get UTC, as `Date.getTimezoneOffset` gives it. */
        offset: z.int().min(-900).max(900),
      }),
    )
    .handler(({ context: { db }, input: { days, offset } }) => {
      const dayOf = (at: number) => Math.floor((at - offset * 60_000) / DAY_MS);
      const today = dayOf(Date.now());
      const from = (today - days + 1) * DAY_MS + offset * 60_000;
      const rows = db
        .select({
          botId: messages.botId,
          name: messages.authorName,
          at: messages.createdAt,
          input: messages.inputTokens,
          output: messages.outputTokens,
          author: messages.author,
        })
        .from(messages)
        .where(gte(messages.createdAt, from))
        .all()
        .filter(({ author }) => author === "bot");
      const byDay = Array.from({ length: days }, () => 0);
      const byBot = new Map<string, { name: string; replies: number; tokens: number }>();
      for (const row of rows) {
        const tokens = row.input + row.output;
        const index = dayOf(row.at) - (today - days + 1);
        byDay[index] = (byDay[index] ?? 0) + 1;
        const key = row.botId ?? row.name;
        const known = byBot.get(key) ?? { name: row.name, replies: 0, tokens: 0 };
        byBot.set(key, {
          name: row.name,
          replies: known.replies + 1,
          tokens: known.tokens + tokens,
        });
      }
      const extra = db.select().from(extraUsage).where(gte(extraUsage.createdAt, from)).all();
      for (const { botId, botName, inputTokens, outputTokens } of extra) {
        const key = botId ?? botName;
        const known = byBot.get(key) ?? { name: botName, replies: 0, tokens: 0 };
        byBot.set(key, { ...known, tokens: known.tokens + inputTokens + outputTokens });
      }
      return {
        byDay,
        bots: [...byBot].map(([id, bot]) => ({ id, ...bot })).sort((a, b) => b.replies - a.replies),
      };
    }),
};

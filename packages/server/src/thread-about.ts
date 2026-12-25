import { and, asc, count, desc, eq, gt, sql } from "drizzle-orm";
import { HISTORY_CHARS } from "./chat.ts";
import type { Db } from "./db.ts";
import { messages, threads } from "./schema.ts";

const MAX_LOOKED_AT = 300;
const MAX_SOURCES = 40;
const LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"')\]`]+/g;

/** The web pages that bots pointed to, the newest first, each once. */
export function linksIn(texts: string[]): { url: string; title: string }[] {
  const found = new Map<string, { url: string; title: string }>();
  for (const text of texts) {
    for (const [whole, name, address] of text.matchAll(LINK)) {
      const url = URL.parse(address ?? whole.replace(/[.,;:!?]+$/, ""));
      if (!url || found.has(url.href)) continue;
      const title = name?.replace(/[*_`]/g, "").trim();
      found.set(url.href, { url: url.href, title: title || url.host.replace(/^www\./, "") });
    }
  }
  return [...found.values()].slice(0, MAX_SOURCES);
}

/** What the panel beside a chat says about it. */
export function aboutThread(db: Db, id: string) {
  const thread = db.select().from(threads).where(eq(threads.id, id)).get();
  const here = eq(messages.threadId, id);
  const whole = and(here, gt(messages.id, thread?.summarizedTo ?? 0));
  const size = db
    .select({ chars: sql<number>`coalesce(sum(length(${messages.text})), 0)` })
    .from(messages)
    .where(whole)
    .get();
  const replies = db
    .select()
    .from(messages)
    .where(and(here, eq(messages.author, "bot")))
    .orderBy(desc(messages.id))
    .limit(MAX_LOOKED_AT)
    .all();
  const first = db.select().from(messages).where(here).orderBy(asc(messages.id)).limit(1).get();
  return {
    messages: db.select({ all: count() }).from(messages).where(here).get()?.all ?? 0,
    since: first?.createdAt ?? null,
    /** How much is read word for word, and where the older part gets summed up. */
    chars: size?.chars ?? 0,
    limit: HISTORY_CHARS,
    summedUp: (thread?.summarizedTo ?? 0) > 0,
    /** What the model read for the last reply: instructions, memory, tools and this chat. */
    lastRead: replies.find(({ inputTokens }) => inputTokens)?.inputTokens ?? null,
    sources: linksIn(replies.filter(({ status }) => status === "done").map(({ text }) => text)),
  };
}

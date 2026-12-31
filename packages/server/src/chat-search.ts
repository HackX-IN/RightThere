import type { Tools } from "@rightthere/llm";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { outside } from "./outside.ts";
import { memories, messages, threadBots, threads } from "./schema.ts";

export const SEARCH_CHATS = "search_chats";
const MAX_HITS = 8;
const MAX_NOTES = 5;
const MAX_WORDS = 12;
const AROUND = 500;
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Runs before a search. Returns why it may not happen, or nothing. */
export type Allow = (input: Record<string, unknown>) => string | undefined;

/**
 * Lets a bot look through the chats it is part of, and through its own notes (decision 75). Like its
 * library this passes no gate: it changes nothing and nothing leaves the computer. Chats that it has
 * no part in stay closed to it.
 */
export function withChats(
  tools: Tools,
  { db, botId, messageId, allow }: { db: Db; botId: string; messageId: number; allow: Allow },
): Tools {
  return {
    specs: [
      ...tools.specs,
      {
        name: SEARCH_CHATS,
        reads: true,
        description:
          "Searches your earlier chats with the owner and everything you remember. Use it when they refer to something said or decided before that is not in this chat. Give the few words that must have been used, in the language of the chat.",
        inputSchema: {
          type: "object",
          properties: {
            words: { type: "string", description: "For example: quote roof repair" },
            after: { type: "string", description: "From this day on, YYYY-MM-DD." },
            before: {
              type: "string",
              description: "Up to this day, YYYY-MM-DD, that day included.",
            },
          },
          required: ["words"],
          additionalProperties: false,
        },
      },
    ],
    call: async (tool, input) => {
      if (tool !== SEARCH_CHATS) return tools.call(tool, input);
      const given = z
        .object({
          words: z.string().trim().min(1).max(200),
          after: DAY.optional(),
          before: DAY.optional(),
        })
        .safeParse(input);
      const words = given.data && queryOf(given.data.words);
      if (!given.data || !words) {
        return { text: "Give some words, and days as YYYY-MM-DD.", isError: true };
      }
      const refused = allow(given.data);
      if (refused) return { text: refused, isError: true };
      return { text: search(db, botId, messageId, words, given.data) };
    },
  };
}

/** Each word stands in quotes, so nothing in it is read as an operator of the search. */
function queryOf(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)]
    .slice(0, MAX_WORDS)
    .map((word) => (word.length > 2 ? `"${word}"*` : `"${word}"`))
    .join(" OR ");
}

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);

function search(
  db: Db,
  botId: string,
  messageId: number,
  words: string,
  { after, before }: { after?: string | undefined; before?: string | undefined },
): string {
  const own = db
    .select({ id: threadBots.threadId })
    .from(threadBots)
    .where(eq(threadBots.botId, botId));
  const from = after ? dayStart(after) : undefined;
  const until = before ? dayStart(before) : undefined;
  const hits = db
    .select({
      ...{ text: messages.text, author: messages.author, name: messages.authorName },
      ...{ at: messages.createdAt, title: threads.title },
      found: sql<string>`snippet(messages_fts, 0, char(2), char(2), '', 1)`,
    })
    .from(messages)
    .innerJoin(sql`messages_fts`, sql`messages_fts.rowid = ${messages.id}`)
    .innerJoin(threads, eq(threads.id, messages.threadId))
    .where(
      and(
        sql`messages_fts match ${words}`,
        inArray(messages.threadId, own),
        eq(messages.status, "done"),
        lt(messages.id, messageId),
        // The question itself holds the very words that are looked for.
        sql`${messages.id} is not (select q.id from messages q join messages own on own.id = ${messageId} where q.thread_id = own.thread_id and q.author = 'owner' and q.id < own.id order by q.id desc limit 1)`,
        from ? gte(messages.createdAt, from) : undefined,
        until ? lt(messages.createdAt, until + 86_400_000) : undefined,
      ),
    )
    .orderBy(sql`bm25(messages_fts)`)
    .limit(MAX_HITS)
    .all();
  const notes = db
    .select({ text: memories.text })
    .from(memories)
    .where(eq(memories.botId, botId))
    .all()
    .filter(({ text }) => {
      const lower = text.toLowerCase();
      return [...words.matchAll(/"([^"]+)"/g)].some(([, word = ""]) => lower.includes(word));
    })
    .slice(-MAX_NOTES);
  if (hits.length === 0 && notes.length === 0) {
    return "Nothing in your chats matches. Try other words, and tell the owner if you still find nothing.";
  }
  const lines = hits.map(({ text, author, name, at, title, found }) => {
    const day = new Date(at).toISOString().slice(0, 10);
    const who = author === "owner" ? "the owner" : name;
    return `[${day}, in “${title}”, ${who} wrote]\n${passage(text, found)}`;
  });
  if (notes.length > 0) lines.push(`[You remember]\n${notes.map(({ text }) => text).join("\n")}`);
  return outside("earlier chats", lines.join("\n\n"));
}

/** The part of a long message around the first word that was found. */
function passage(text: string, found: string): string {
  if (text.length <= 2 * AROUND) return text;
  const word = found.split("\u0002")[1] ?? "";
  const at = Math.max(0, text.indexOf(word) - AROUND / 2);
  return `${at > 0 ? "…" : ""}${text.slice(at, at + 2 * AROUND)}…`;
}

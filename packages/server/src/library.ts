import type { Tools } from "@rightthere/llm";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { extract, FileError, KINDS } from "./extract.ts";
import { readFiles } from "./files.ts";
import { outside } from "./outside.ts";
import { READ_DOCUMENT } from "./prompt.ts";
import { botDocuments, bots } from "./schema.ts";

/** The owner's documents for one bot, which it reads when a task needs them. */
export const MAX_DOCUMENTS = 50;
export const MAX_DOCUMENT_CHARS = 400_000;
export const PAGE_CHARS = 8_000;
const WINDOW = 700;
const STEP = 500;
const MAX_HITS = 6;
const MAX_QUERY = 200;

export function documentsOf(db: Db, botId: string) {
  return db
    .select({
      id: botDocuments.id,
      name: botDocuments.name,
      size: botDocuments.size,
      cut: botDocuments.cut,
      chars: sql<number>`length(${botDocuments.text})`,
    })
    .from(botDocuments)
    .where(eq(botDocuments.botId, botId))
    .orderBy(asc(botDocuments.name))
    .all();
}

/** A file with the same name as an earlier one takes its place. */
export async function addDocuments(db: Db, botId: string, files: File[]): Promise<void> {
  const added = (await readFiles(files)).map(({ name, type, data }) => {
    if (type.startsWith("image/") || type === "application/pdf") {
      throw new FileError(
        `${name} cannot be kept. The library takes ${KINDS}. Photos and PDFs can be added to a message.`,
      );
    }
    const { text, cut } = extract(data, name, MAX_DOCUMENT_CHARS);
    return { botId, name, size: data.length, text, cut };
  });
  db.transaction((tx) => {
    if (!tx.select().from(bots).where(eq(bots.id, botId)).get()) {
      throw new FileError("This bot is gone.");
    }
    for (const document of added) {
      tx.insert(botDocuments)
        .values(document)
        .onConflictDoUpdate({ target: [botDocuments.botId, botDocuments.name], set: document })
        .run();
    }
    if (documentsOf(db, botId).length > MAX_DOCUMENTS) {
      throw new FileError(`A bot can keep at most ${MAX_DOCUMENTS} documents. Remove some first.`);
    }
  });
}

/**
 * Lets a bot read the documents the owner gave it. Like opening a skill this passes no gate: it
 * changes nothing and reaches only this bot's own rows. The text is wrapped as outside text.
 */
export function withLibrary(tools: Tools, db: Db, botId: string, names: string[]): Tools {
  return {
    specs: [
      ...tools.specs,
      {
        name: READ_DOCUMENT,
        reads: true,
        description:
          "Reads one of the documents in your library. Give search to get the passages with those words, or page to read it in order.",
        inputSchema: {
          type: "object",
          properties: {
            name: { type: "string", enum: names },
            search: { type: "string", description: "Words to look for." },
            page: { type: "integer", minimum: 1 },
          },
          required: ["name"],
          additionalProperties: false,
        },
      },
    ],
    call: async (tool, input) => {
      if (tool !== READ_DOCUMENT) return tools.call(tool, input);
      const given = z
        .object({
          name: z.string(),
          search: z.string().max(MAX_QUERY).optional(),
          page: z.int().positive().optional(),
        })
        .safeParse(input);
      if (!given.success) {
        return { text: "Give a name, and a search or a page number.", isError: true };
      }
      const { name, search, page } = given.data;
      const document = db
        .select({ name: botDocuments.name, text: botDocuments.text, cut: botDocuments.cut })
        .from(botDocuments)
        .where(and(eq(botDocuments.botId, botId), eq(botDocuments.name, name)))
        .get();
      if (!document) {
        return { text: "Your library has no document with that name.", isError: true };
      }
      return { text: search?.trim() ? find(document, search) : read(document, page ?? 1) };
    },
  };
}

type Document = { name: string; text: string; cut: boolean };

const pagesOf = (text: string) => Math.max(1, Math.ceil(text.length / PAGE_CHARS));

function read({ name, text, cut }: Document, page: number): string {
  const pages = pagesOf(text);
  const at = Math.min(page, pages);
  const part = text.slice((at - 1) * PAGE_CHARS, at * PAGE_CHARS);
  const more =
    at < pages
      ? ` Ask for page ${at + 1} to read on.`
      : cut
        ? " The file was longer: only this much was kept."
        : "";
  return `[Page ${at} of ${pages}.${more}]\n${outside(name, part)}`;
}

/** The passages that hold most of the words, the whole phrase first. */
function find({ name, text }: Document, search: string): string {
  const lower = text.toLowerCase();
  const phrase = search.trim().toLowerCase();
  const words = [...new Set(phrase.split(/\s+/))];
  const hits: { at: number; score: number }[] = [];
  for (let at = 0; at < lower.length; at += STEP) {
    const window = lower.slice(at, at + WINDOW);
    const score =
      words.filter((word) => window.includes(word)).length +
      (window.includes(phrase) ? words.length : 0);
    if (score > 0) hits.push({ at, score });
  }
  const best: typeof hits = [];
  for (const hit of hits.sort((a, b) => b.score - a.score || a.at - b.at)) {
    if (best.every(({ at }) => Math.abs(at - hit.at) >= WINDOW)) best.push(hit);
    if (best.length === MAX_HITS) break;
  }
  if (best.length === 0) {
    return `Nothing in it matches. It has ${pagesOf(text)} pages: try other words or read a page.`;
  }
  const passages = best
    .sort((a, b) => a.at - b.at)
    .map(({ at }) => `(page ${Math.floor(at / PAGE_CHARS) + 1})\n${text.slice(at, at + WINDOW)}`);
  return `[Passages that match. Read a page for more.]\n${outside(name, passages.join("\n\n…\n\n"))}`;
}

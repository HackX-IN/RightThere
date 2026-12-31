import type { Tools } from "@rightthere/llm";
import { z } from "zod";
import { outside } from "./outside.ts";

export const READ_MORE = "read_more";
/** About 4,000 tokens. Most questions are answered by the start, and each round sends it again. */
const SHOWN = 16_000;
/** What leads to the next page stands last, so the end is always shown. */
const END = 3_000;
const PIECE = 12_000;
const AROUND = 400;
const MAX_FOUND = 8;
/** Not more than this many long results are kept for one reply. */
const MAX_KEPT = 20;

const wanted = z.object({
  id: z.string(),
  find: z.string().trim().min(1).max(200).optional(),
  from: z.int().min(0).optional(),
});

/**
 * Shows the start and the end of a long result, and lets the model ask for the rest. It is held for
 * this reply only, and passes no gate: the result was already given to this bot.
 */
export function withMore(tools: Tools): Tools {
  const kept = new Map<string, string>();
  let count = 0;
  return {
    specs: [
      ...tools.specs,
      {
        name: READ_MORE,
        description:
          "Gives more of a long result that was shown in part. With `find` you get the places that contain that text, which is the quickest. With `from` you get the text from that position on.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "As the result says, for example r1." },
            find: { type: "string", description: "The exact word, name or number." },
            from: { type: "integer", minimum: 0 },
          },
          required: ["id"],
          additionalProperties: false,
        },
        reads: true,
      },
    ],
    call: async (name, input) => {
      if (name === READ_MORE) return more(kept, input);
      const result = await tools.call(name, input);
      const { text } = result;
      if (text.length <= SHOWN) return result;
      const id = `r${++count}`;
      const [oldest] = kept.keys();
      if (oldest && kept.size >= MAX_KEPT) kept.delete(oldest);
      kept.set(id, text);
      const start = SHOWN - END;
      const left = text.length - SHOWN;
      return {
        ...result,
        text: `${text.slice(0, start)}\n[${left} characters are left out here. If the answer may be in them, call ${READ_MORE} with id "${id}" and find, or from ${start}.]\n${text.slice(-END)}`,
      };
    },
  };
}

function more(kept: Map<string, string>, input: unknown) {
  const given = wanted.safeParse(input).data;
  const text = given && kept.get(given.id);
  if (!given || text === undefined) {
    return {
      text: `There is no such result now. Give one of: ${[...kept.keys()]}.`,
      isError: true,
    };
  }
  if (given.find === undefined) {
    const from = Math.min(given.from ?? 0, text.length);
    const to = Math.min(from + PIECE, text.length);
    const rest = to < text.length ? ` The next part is from ${to}.` : " This is the end.";
    return {
      text: `${outside("the rest of a result", text.slice(from, to))}\n[${from} to ${to} of ${text.length}.${rest}]`,
    };
  }
  const places: string[] = [];
  const lower = text.toLowerCase();
  const word = given.find.toLowerCase();
  let missed = 0;
  let at = lower.indexOf(word, given.from ?? 0);
  while (at >= 0) {
    const [start, end] = [Math.max(0, at - AROUND), Math.min(text.length, at + AROUND)];
    if (places.length < MAX_FOUND) places.push(`[at ${at}] …${text.slice(start, end)}…`);
    else missed++;
    // Places that are already in sight are not shown twice.
    at = lower.indexOf(word, end);
  }
  if (places.length === 0) return { text: `"${given.find}" is not in this result.` };
  const note = missed ? `\n[${missed} more places. Give a longer text, or from.]` : "";
  return { text: `${outside("the rest of a result", places.join("\n\n"))}${note}` };
}

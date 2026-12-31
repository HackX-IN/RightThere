/** What a tool is searched by. */
export interface Findable {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** How often this bot used it before with success. */
  used?: number;
}

const MAX_FOUND = 5;
const MAX_ABOUT = 600;
const MAX_HINT = 160;
/** The usual values of BM25: how fast repeating a word stops counting, and how much length does. */
const K1 = 1.2;
const B = 0.6;
const IN_NAME = 3;
const IN_PARAMETER = 0.5;
/** A word that only means the same counts for less than the word itself. */
const SAME_MEANING = 0.6;

/** Words that services use for the same thing. Queries without a hit are in Activity, to add more. */
const MEANINGS = [
  "create make add new write compose insert generate start open",
  "delete remove archive trash erase discard clear cancel",
  "find search list get show look read fetch see view query lookup check retrieve browse",
  "update change edit modify set rename move adjust reschedule",
  "send post reply share forward deliver publish",
  "finish complete close resolve done",
  "assign give delegate",
  "upload attach import",
  "download export save",
  "email mail gmail inbox",
  "event meeting appointment calendar",
  "task todo ticket issue card reminder",
  "document doc page note wiki",
  "person people user member contact assignee",
  "file attachment",
  "comment remark",
  "invoice bill receipt",
  "folder directory",
  "label tag",
  "payment charge transaction",
];
const SAME = new Map(
  MEANINGS.flatMap((line, at) => line.split(" ").map((word) => [word, `=${at}`])),
);
const SKIP = new Set(
  "a an the my me i you it its of for to in on at by with and or from is are be this that all any please want need would like can could some into what which who how".split(
    " ",
  ),
);

/** "createTasks" and "create_task" are the same words. */
export function wordsOf(text: string): string[] {
  const parts = text
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .match(/[\p{L}\p{N}]{2,}/gu);
  return (parts ?? []).filter((word) => !SKIP.has(word)).map(stem);
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** How much each word of a tool counts, with what it means beside it. */
export function weigh({ name, description, inputSchema }: Findable): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (words: string[], weight: number) => {
    for (const word of words) {
      const meaning = SAME.get(word);
      for (const key of meaning ? [word, meaning] : [word]) {
        counts.set(key, (counts.get(key) ?? 0) + weight);
      }
    }
  };
  add(wordsOf(name), IN_NAME);
  add(wordsOf(description.slice(0, MAX_ABOUT)), 1);
  const { properties } = inputSchema;
  if (properties && typeof properties === "object") {
    add(Object.keys(properties).flatMap(wordsOf), IN_PARAMETER);
  }
  return counts;
}

/** Scores each thing by how well it fits the words of a question. What does not fit is left out. */
export function rank<Thing>(
  things: { thing: Thing; counts: Map<string, number> }[],
  query: string,
): { thing: Thing; score: number }[] {
  const asked = [...new Set(wordsOf(query))];
  const wanted = new Map(asked.map((word) => [word, 1]));
  for (const word of asked) {
    const meaning = SAME.get(word);
    if (meaning) wanted.set(meaning, SAME_MEANING);
  }
  const lengths = things.map(({ counts }) => [...counts.values()].reduce((sum, n) => sum + n, 0));
  const usual = lengths.reduce((sum, length) => sum + length, 0) / Math.max(1, things.length);
  const rarity = new Map(
    [...wanted.keys()].map((word) => {
      const holding = things.filter(({ counts }) => counts.has(word)).length;
      return [word, Math.log(1 + (things.length - holding + 0.5) / (holding + 0.5))];
    }),
  );
  return things
    .map(({ thing, counts }, at) => {
      const long = K1 * (1 - B + (B * (lengths[at] ?? 0)) / (usual || 1));
      let score = 0;
      for (const [word, weight] of wanted) {
        const count = counts.get(word) ?? 0;
        score += (weight * (rarity.get(word) ?? 0) * count * (K1 + 1)) / (count + long);
      }
      return { thing, score };
    })
    .filter(({ score }) => score > 0);
}

/** The tools that fit a question best. */
export function findTools<Tool extends Findable>(tools: Tool[], query: string): Tool[] {
  return (
    rank(
      tools.map((thing) => ({ thing, counts: weigh(thing) })),
      query,
    )
      // Enough to decide between two that fit about as well, and never to bring in one that does not.
      .map(({ thing, score }) => ({
        tool: thing,
        score: score * (1 + 0.1 * Math.min(3, Math.log2(1 + (thing.used ?? 0)))),
      }))
      .sort((a, b) => b.score - a.score || (a.tool.name < b.tool.name ? -1 : 1))
      .slice(0, MAX_FOUND)
      .map(({ tool }) => tool)
  );
}

export const shorten = (text: string, most = MAX_ABOUT) =>
  text.length > most ? `${text.slice(0, most).trimEnd()}…` : text;

/** A schema as short as a model can still fill in. What it sends is checked against the whole one. */
export function trimmed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(trimmed);
  if (typeof schema !== "object" || schema === null) return schema;
  return Object.fromEntries(
    Object.entries(schema).flatMap(([key, value]) => {
      // Below these, a key is the name of an argument, and an argument may be called "title".
      if (
        ["properties", "$defs", "definitions"].includes(key) &&
        value &&
        typeof value === "object"
      ) {
        const named = Object.entries(value).map(([name, one]) => [name, trimmed(one)]);
        return [[key, Object.fromEntries(named)]];
      }
      if (["enum", "const", "default", "required"].includes(key)) return [[key, value]];
      if (["$schema", "$id", "title", "examples", "example"].includes(key)) return [];
      if (key === "description" && typeof value === "string")
        return [[key, shorten(value, MAX_HINT)]];
      return [[key, trimmed(value)]];
    }),
  );
}

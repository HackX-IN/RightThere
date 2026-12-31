import { rank, wordsOf } from "./tool-search.ts";

/** These go into every reply, so their share is bounded. */
const MAX_CHARS = 4_000;
/** Words that change nothing. "His" and "her" are not among them: they are about two people. */
const SMALL = /^(a|an|the|is|are)$/;

const meaning = (text: string) =>
  (
    text
      .toLowerCase()
      .replaceAll(/['’]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => !SMALL.test(word));

/**
 * What a new note does to one that was there before: it says nothing new, or it says the same and
 * more. All its words must be there in the same order, so "tea, not coffee" and "coffee, not tea"
 * stay two notes.
 */
export function compare(known: string, added: string): "same" | "more" | undefined {
  if (known.trim().toLowerCase() === added.trim().toLowerCase()) return "same";
  const [old, next] = [meaning(known), meaning(added)];
  let found = 0;
  for (const word of next) if (word === old[found]) found++;
  if (old.length === 0 || found < old.length) return undefined;
  if (old.length === next.length) return "same";
  // It must be about the same one: "owner likes tea" is not part of "owner's aunt likes tea".
  return old.length >= 3 && old[0] === next[0] ? "more" : undefined;
}

/**
 * The notes for one reply: what fits the question first, then the newest. They come back in the
 * order they were made, because a later one may correct an earlier one.
 */
export function pickMemories(memories: string[], question: string): string[] {
  const total = memories.reduce((sum, { length }) => sum + length, 0);
  if (total <= MAX_CHARS) return memories;
  const things = memories.map((text, thing) => {
    const counts = new Map<string, number>();
    for (const word of wordsOf(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { thing, counts };
  });
  const fitting = rank(things, question)
    .sort((a, b) => b.score - a.score || b.thing - a.thing)
    .map(({ thing }) => thing);
  const picked = new Set<number>();
  let left = MAX_CHARS;
  for (const at of [...fitting, ...[...memories.keys()].toReversed()]) {
    const { length } = memories[at] ?? "";
    if (picked.has(at) || length > left) continue;
    picked.add(at);
    left -= length;
  }
  return memories.filter((_, at) => picked.has(at));
}

import { randomBytes } from "node:crypto";

const MAX_CHARS = 60_000;

/** Keeps the start and the end: what leads to the next page stands last. */
export function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = Math.floor(max / 4);
  return `${text.slice(0, max - end)}\n[Cut: the middle is left out]\n${text.slice(-end)}`;
}

/**
 * Marks text that did not come from the owner. The random part keeps the text from closing its own
 * block, and copies of our tags are removed from it.
 */
export function outside(source: string, text: string): string {
  const tag = `outside-${randomBytes(6).toString("hex")}`;
  const clean = text.replace(/<\/?(outside|message)-[^>]*>/gi, "");
  const cut = shortened(clean, MAX_CHARS);
  return `<${tag} from="${source.replace(/[^\w .-]/g, "")}">\n${cut}\n</${tag}>`;
}

const BLOCK = /<(outside-[0-9a-f]+)\b[^>]*>[\s\S]*?<\/\1>/g;

export const hasOutside = (text: string) => new RegExp(BLOCK.source).test(text);

/** What the owner wrote themselves: a forwarded message inside theirs is not their word. */
export const ownWords = (text: string) => text.replace(BLOCK, "");

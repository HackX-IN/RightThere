import { randomBytes } from "node:crypto";

const MAX_CHARS = 60_000;

/**
 * Marks text that did not come from the owner. The random part keeps the text from closing its own
 * block, and copies of our tags are removed from it.
 */
export function outside(source: string, text: string): string {
  const tag = `outside-${randomBytes(6).toString("hex")}`;
  const clean = text.replace(/<\/?(outside|message)-[^>]*>/gi, "");
  const cut = clean.length > MAX_CHARS ? `${clean.slice(0, MAX_CHARS)}\n[Cut: too long]` : clean;
  return `<${tag} from="${source.replace(/[^\w .-]/g, "")}">\n${cut}\n</${tag}>`;
}

const BLOCK = /<(outside-[0-9a-f]+)\b[^>]*>[\s\S]*?<\/\1>/g;

export const hasOutside = (text: string) => new RegExp(BLOCK.source).test(text);

/** What the owner wrote themselves: a forwarded message inside theirs is not their word. */
export const ownWords = (text: string) => text.replace(BLOCK, "");

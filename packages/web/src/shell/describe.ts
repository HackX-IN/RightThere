import { readLook } from "../bots/avatar.tsx";
import type { Bot, Thread } from "../lib/api.ts";

export const looksOf = ({ botIds }: Thread, bots: Bot[]) =>
  botIds.flatMap((id) => {
    const bot = bots.find((other) => other.id === id);
    return bot ? readLook(bot.avatar, bot.id) : [];
  });

export function describe(thread: Thread, bots: Bot[]) {
  const bot = thread.kind === "direct" ? bots.find(({ id }) => id === thread.botIds[0]) : undefined;
  return bot
    ? { name: bot.name, look: readLook(bot.avatar, bot.id), looks: [] }
    : { name: thread.title, look: undefined, looks: looksOf(thread, bots) };
}

export function previewOf({ last, kind, waiting }: Thread): string {
  if (!last) return "Say hello";
  if (waiting) return "Needs your OK";
  if (last.status === "queued") return "Thinking…";
  if (last.status === "running") return "Writing…";
  if (last.status === "failed") return "Could not reply";
  const text = last.preview
    // Code, charts and the lines of tables say little in one short line.
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/\[!\w+\]/g, " ")
    .replace(/[*_`#>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (last.author === "owner") {
    return text ? `You: ${text}` : last.files ? "You sent a file" : "You sent code or a table";
  }
  return kind === "group"
    ? `${last.authorName}: ${text}`
    : text || (last.preview.trim() ? "Sent code or a table" : "Sent an artifact");
}

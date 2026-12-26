import { ORPCError } from "@orpc/server";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "./db.ts";
import { artifacts } from "./schema.ts";

export const MAX_ARTIFACT_EDIT_CHARS = 200_000;

function refuse(code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT", message: string): never {
  throw new ORPCError(code, { message });
}

/**
 * The owner's change to a document or table, saved over the newest version. That version is the one
 * the bot is shown again, so no older one can be changed.
 */
export function editArtifact(db: Db, id: string, content: string): void {
  const text = content.trim();
  if (!text || text.includes("\0")) refuse("BAD_REQUEST", "There is nothing to save.");
  if (text.length > MAX_ARTIFACT_EDIT_CHARS) refuse("BAD_REQUEST", "That is too long to save.");
  const found = db.select().from(artifacts).where(eq(artifacts.id, id)).get();
  if (!found) refuse("NOT_FOUND", "It was deleted.");
  if (found.kind !== "document" && found.kind !== "table") {
    refuse("BAD_REQUEST", "Only documents and tables can be edited.");
  }
  const newer = db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(
      and(
        eq(artifacts.threadId, found.threadId),
        eq(artifacts.title, found.title),
        gt(artifacts.messageId, found.messageId),
      ),
    )
    .get();
  if (newer) refuse("CONFLICT", "The bot made a newer version. Edit that one.");
  db.update(artifacts).set({ content: text, edited: true }).where(eq(artifacts.id, id)).run();
}

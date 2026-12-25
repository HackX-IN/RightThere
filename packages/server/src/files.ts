import { type Attachment, IMAGE_TYPES, PDF_TYPE } from "@rightthere/llm";
import { asc, inArray } from "drizzle-orm";
import type { Db } from "./db.ts";
import { messageFiles } from "./schema.ts";

const MAX_FILES = 5;
const MB = 1024 * 1024;
const MAX_FILE_BYTES = 10 * MB;
const MAX_TOTAL_BYTES = 20 * MB;
const MAX_NAME = 120;

/** The message is for the owner. */
export class FileError extends Error {
  override name = "FileError";
}

type FileType = Attachment["type"];

export const isImage = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type);

/** Checks what the owner adds to a message. */
export async function readFiles(files: File[]): Promise<Attachment[]> {
  if (files.length > MAX_FILES) {
    throw new FileError(`A message can hold at most ${MAX_FILES} files.`);
  }
  if (files.some(({ size }) => size > MAX_FILE_BYTES)) {
    throw new FileError("A file can be at most 10 MB.");
  }
  if (files.reduce((sum, { size }) => sum + size, 0) > MAX_TOTAL_BYTES) {
    throw new FileError("The files of one message can be at most 20 MB together.");
  }
  return Promise.all(
    files.map(async (file) => {
      const data = new Uint8Array(await file.arrayBuffer());
      const type = typeOf(data);
      if (!type) {
        throw new FileError("Only photos (JPEG, PNG, WebP, GIF) and PDFs can be added.");
      }
      return { name: cleanName(file.name, type), type, data };
    }),
  );
}

/** By the first bytes, because the name and the claimed type can say anything. */
export function typeOf(data: Uint8Array): FileType | undefined {
  const start = Buffer.from(data.subarray(0, 12)).toString("latin1");
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (/^GIF8[79]a/.test(start)) return "image/gif";
  if (start.startsWith("RIFF") && start.slice(8) === "WEBP") return "image/webp";
  if (start.startsWith("%PDF-")) return PDF_TYPE;
  return undefined;
}

/** Without slashes and signs that nobody sees or that turn text around. */
export function cleanName(name: string, type: FileType): string {
  const clean = name
    .replace(/[\\/]/g, "_")
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(clean)) return `file.${type.split("/")[1]}`;
  const ending = /\.[A-Za-z0-9]{1,8}$/.exec(clean)?.[0] ?? "";
  const stem = clean.slice(0, clean.length - ending.length).slice(0, MAX_NAME - ending.length);
  // The cut can go through the middle of a sign.
  return stem.replace(/\p{Cs}$/u, "") + ending;
}

/** Without the data, in the order in which they were sent. */
export function filesOf(db: Db, messageIds: number[]) {
  const { id, messageId, name, type, size } = messageFiles;
  return db
    .select({ id, messageId, name, type, size })
    .from(messageFiles)
    .where(inArray(messageFiles.messageId, messageIds))
    .orderBy(asc(messageFiles.messageId), asc(messageFiles.position))
    .all();
}

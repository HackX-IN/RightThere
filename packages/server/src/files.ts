import { type Attachment, IMAGE_TYPES, PDF_TYPE } from "@rightthere/llm";
import { asc, inArray } from "drizzle-orm";
import type { Db } from "./db.ts";
import {
  type DocumentType,
  extract,
  FileError,
  isDocument,
  TEXT_TYPE,
  XLSX_TYPE,
} from "./extract.ts";
import { messageFiles } from "./schema.ts";

const MAX_FILES = 5;
const MB = 1024 * 1024;
const MAX_FILE_BYTES = 10 * MB;
const MAX_TOTAL_BYTES = 20 * MB;
const MAX_NAME = 120;

export { FileError };

type FileType = Attachment["type"] | DocumentType;
/** A file of a message: one that the model looks at itself, or one whose words are taken out. */
export type Added = Omit<Attachment, "type"> & { type: FileType };

export const isImage = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type);

/** Checks what the owner adds to a message. */
export async function readFiles(files: File[]): Promise<Added[]> {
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
      const seen = typeOf(data);
      if (seen) return { name: cleanName(file.name, seen), type: seen, data };
      // Read here once, so that a file nobody can read is refused before it is sent. One
      // character is enough for that.
      const { type } = extract(data, cleanName(file.name, TEXT_TYPE), 1);
      return { name: cleanName(file.name, type), type, data };
    }),
  );
}

/** By the first bytes, because the name and the claimed type can say anything. */
export function typeOf(data: Uint8Array): Attachment["type"] | undefined {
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
  if (!/[\p{L}\p{N}]/u.test(clean)) {
    const short = isDocument(type)
      ? type === TEXT_TYPE
        ? "txt"
        : type === XLSX_TYPE
          ? "xlsx"
          : "docx"
      : type.split("/")[1];
    return `file.${short}`;
  }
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

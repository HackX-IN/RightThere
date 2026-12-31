import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { eq, getTableColumns, inArray } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type { Db } from "./db.ts";
import {
  approvals,
  artifacts,
  auditLog,
  auditWords,
  botDocuments,
  botSkills,
  bots,
  botToolSources,
  extraUsage,
  meetings,
  memories,
  messageFiles,
  messages,
  ownerRules,
  projects,
  scheduleRuns,
  schedules,
  settings,
  skillDrafts,
  skills,
  stepResults,
  telegramBots,
  telegramChats,
  telegramSent,
  telegramUsers,
  threadBots,
  threads,
  toolSources,
  tools,
  triggerRuns,
  triggers,
} from "./schema.ts";
import { open, seal, type Vault } from "./vault.ts";

const MAGIC = Buffer.from("RightThere backup 1\n");
const SALT_BYTES = 16;
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
export const MAX_BACKUP_BYTES = 256 * 1024 * 1024;

// Parents come before the tables that refer to them.
const TABLES = {
  settings,
  bots,
  threads,
  threadBots,
  messages,
  stepResults,
  messageFiles,
  extraUsage,
  memories,
  skills,
  botSkills,
  skillDrafts,
  botDocuments,
  artifacts,
  toolSources,
  tools,
  botToolSources,
  approvals,
  auditLog,
  auditWords,
  ownerRules,
  schedules,
  scheduleRuns,
  projects,
  triggers,
  triggerRuns,
  telegramBots,
  telegramUsers,
  telegramChats,
  telegramSent,
  meetings,
};

const contentsSchema = z.object({
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  secrets: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
});

export class BackupError extends Error {
  override name = "BackupError";
}

export async function createBackup(
  db: Db,
  vault: Vault,
  options: { passphrase: string; includeSecrets: boolean },
): Promise<Buffer> {
  // One transaction, so every table shows the same moment.
  const contents = db.transaction(() => ({
    tables: Object.fromEntries(
      Object.entries(TABLES).map(([name, table]) => [
        name,
        db.select().from(table).all().map(packRow),
      ]),
    ),
    ...(options.includeSecrets
      ? { secrets: vault.names().map((name) => ({ name, value: vault.get(name) ?? "" })) }
      : {}),
  }));
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(options.passphrase, salt);
  const json = stringify(contents);
  const packed = await promisify(gzip)(json);
  const file = Buffer.concat([MAGIC, salt, seal(key, MAGIC.toString(), packed)]);
  // Better no backup than one that turns out to be useless on the day it is needed.
  if (Buffer.byteLength(json) > MAX_UNPACKED_BYTES || file.length > MAX_BACKUP_BYTES) {
    throw new BackupError(TOO_LARGE);
  }
  return file;
}

/** JSON has no bytes, so they are written as base64. */
function packRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      Buffer.isBuffer(value) ? value.toString("base64") : value,
    ]),
  );
}

function unpackRow(table: SQLiteTable, row: Record<string, unknown>): Record<string, unknown> {
  const columns = getTableColumns(table);
  return Object.fromEntries(
    Object.entries(row).map(([column, value]) => {
      if (columns[column]?.dataType !== "buffer") return [column, value];
      if (typeof value !== "string") throw new TypeError("Not base64.");
      return [column, Buffer.from(value, "base64")];
    }),
  );
}

const TOO_LARGE = "There is too much data for one backup. Delete old chats first.";

function stringify(contents: unknown): string {
  try {
    return JSON.stringify(contents);
  } catch {
    throw new BackupError(TOO_LARGE);
  }
}

/** Replaces everything with the backup, or changes nothing. Secrets stay if the backup has none. */
export async function restoreBackup(
  db: Db,
  vault: Vault,
  file: Buffer,
  passphrase: string,
): Promise<void> {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new BackupError("This is not a RightThere backup.");
  }
  const body = file.subarray(MAGIC.length);
  const key = await deriveKey(passphrase, body.subarray(0, SALT_BYTES));
  let packed: Buffer;
  try {
    packed = open(key, MAGIC.toString(), body.subarray(SALT_BYTES));
  } catch {
    throw new BackupError("The passphrase is wrong or the file is damaged.");
  }
  const contents = await unpack(packed);
  for (const [name, rows] of Object.entries(contents.tables)) {
    const table = Object.hasOwn(TABLES, name) ? TABLES[name as keyof typeof TABLES] : undefined;
    const columns = table && getTableColumns(table);
    if (!columns || rows.some((row) => Object.keys(row).some((column) => !(column in columns)))) {
      throw new BackupError("This backup was made by a newer version of RightThere.");
    }
  }

  try {
    replaceAll(db, vault, contents);
  } catch (error) {
    const code = String((error as { code?: unknown } | undefined)?.code);
    if (!code.startsWith("SQLITE_CONSTRAINT") && !(error instanceof TypeError)) throw error;
    throw new BackupError("This backup does not fit this version of RightThere.");
  }
}

async function unpack(packed: Buffer): Promise<z.infer<typeof contentsSchema>> {
  try {
    const json = await promisify(gunzip)(packed, { maxOutputLength: MAX_UNPACKED_BYTES });
    return contentsSchema.parse(JSON.parse(json.toString()));
  } catch {
    throw new BackupError("This backup cannot be read.");
  }
}

function replaceAll(db: Db, vault: Vault, contents: z.infer<typeof contentsSchema>): void {
  db.transaction((tx) => {
    for (const table of Object.values(TABLES).reverse()) tx.delete(table).run();
    for (const [name, table] of Object.entries(TABLES)) {
      for (const row of contents.tables[name] ?? [])
        tx.insert(table)
          .values(unpackRow(table, row) as never)
          .run();
    }
    // Replies that were waiting when the backup was made must not start now.
    tx.update(messages)
      .set({ status: "stopped" })
      .where(inArray(messages.status, ["queued", "running"]))
      .run();
    // A single task that has run since the backup was made must not run a second time.
    for (const { id, rule, nextAt } of tx.select().from(schedules).all()) {
      if (rule.repeat === "once" && nextAt !== null && nextAt < Date.now()) {
        tx.update(schedules).set({ nextAt: null }).where(eq(schedules.id, id)).run();
      }
    }
    tx.update(approvals).set({ status: "expired" }).where(eq(approvals.status, "waiting")).run();
    // What was running then may have happened.
    tx.update(approvals).set({ status: "unknown" }).where(eq(approvals.status, "running")).run();
    tx.update(auditLog).set({ result: "unknown" }).where(eq(auditLog.result, "started")).run();
    tx.update(meetings)
      .set({ status: "failed", problem: "A backup was restored." })
      .where(inArray(meetings.status, ["joining", "waiting", "live"]))
      .run();
    for (const { name, value } of contents.secrets ?? []) vault.set(name, value);
  });
}

function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const cost = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
    scrypt(passphrase.normalize("NFKC"), salt, 32, cost, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

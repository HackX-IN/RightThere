import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { getTableColumns, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import {
  approvals,
  artifacts,
  auditLog,
  botSkills,
  bots,
  botToolSources,
  meetings,
  memories,
  messages,
  scheduleRuns,
  schedules,
  settings,
  skills,
  telegramBots,
  telegramChats,
  telegramSent,
  telegramUsers,
  threadBots,
  threads,
  toolSources,
  tools,
} from "./schema.ts";
import { open, seal, type Vault } from "./vault.ts";

const MAGIC = Buffer.from("RightThere backup 1\n");
const SALT_BYTES = 16;
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;

// Parents come before the tables that refer to them.
const TABLES = {
  settings,
  bots,
  threads,
  threadBots,
  messages,
  memories,
  skills,
  botSkills,
  artifacts,
  toolSources,
  tools,
  botToolSources,
  approvals,
  auditLog,
  schedules,
  scheduleRuns,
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
      Object.entries(TABLES).map(([name, table]) => [name, db.select().from(table).all()]),
    ),
    ...(options.includeSecrets
      ? { secrets: vault.names().map((name) => ({ name, value: vault.get(name) ?? "" })) }
      : {}),
  }));
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(options.passphrase, salt);
  const packed = await promisify(gzip)(JSON.stringify(contents));
  return Buffer.concat([MAGIC, salt, seal(key, MAGIC.toString(), packed)]);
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
  const json = await promisify(gunzip)(packed, { maxOutputLength: MAX_UNPACKED_BYTES });
  const contents = contentsSchema.parse(JSON.parse(json.toString()));
  for (const [name, rows] of Object.entries(contents.tables)) {
    const table = TABLES[name as keyof typeof TABLES];
    const columns = table && getTableColumns(table);
    if (!columns || rows.some((row) => Object.keys(row).some((column) => !(column in columns)))) {
      throw new BackupError("This backup was made by a newer version of RightThere.");
    }
  }

  db.transaction((tx) => {
    for (const table of Object.values(TABLES).reverse()) tx.delete(table).run();
    for (const [name, table] of Object.entries(TABLES)) {
      for (const row of contents.tables[name] ?? [])
        tx.insert(table)
          .values(row as never)
          .run();
    }
    // Replies that were waiting when the backup was made must not start now.
    tx.update(messages)
      .set({ status: "stopped" })
      .where(inArray(messages.status, ["queued", "running"]))
      .run();
    tx.update(approvals)
      .set({ status: "expired" })
      .where(inArray(approvals.status, ["waiting", "running"]))
      .run();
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

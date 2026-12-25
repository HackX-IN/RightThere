import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

const MIGRATIONS = join(import.meta.dirname, "..", "drizzle");
const COPIES = 3;
const DAY_MS = 86_400_000;
const LOOK_MS = 60 * 60_000;

export type Db = ReturnType<typeof openDatabase>;

/** The message is for the owner. */
export class DatabaseError extends Error {
  override name = "DatabaseError";
}

export function openDatabase(path: string) {
  return update(connect(path));
}

/** Opens the owner's data. Before a new version changes it, a copy is made to go back to. */
export async function openOwnData(path: string, updating = () => {}): Promise<Db> {
  let client: Database.Database | undefined;
  try {
    client = connect(path);
    const { current, newest } = versions(client);
    if (current === undefined || current >= newest) return update(client);
    updating();
    const copy = await copyDatabase(client, path).catch((error: unknown) => {
      if (isDamaged(error)) throw error;
      throw new DatabaseError(
        "RightThere could not copy your data before updating it. Free some disk space and try again.",
      );
    });
    try {
      return update(client);
    } catch (error) {
      client.close();
      // Nothing has used the data since the copy, so putting it back loses nothing.
      await copyFile(copy, `${path}.new`);
      for (const end of ["-wal", "-shm"]) await rm(path + end, { force: true });
      await rename(`${path}.new`, path);
      throw new DatabaseError(
        `Your data could not be updated for this version, so it was left as it was. A copy is at ${copy}`,
        { cause: error },
      );
    }
  } catch (error) {
    client?.close();
    if (!isDamaged(error)) throw error;
    const good = await newestGoodCopy(path);
    throw new DatabaseError(
      good
        ? `The file with your data is damaged: ${path}. To go back, replace it with the newest good copy, ${good}, and delete the files next to it that end in -wal and -shm.`
        : `The file with your data is damaged: ${path}. There is no good copy next to it. Use a backup you saved yourself.`,
      { cause: error },
    );
  }
}

function connect(path: string): Database.Database {
  const client = new Database(path);
  try {
    client.pragma("journal_mode = WAL");
    // An action is marked as started before it runs. A power cut must not undo that, or it runs twice.
    client.pragma("synchronous = FULL");
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
}

/** When the newest change to the tables was made: the one this data has, and the one we know. */
function versions(client: Database.Database): { current: number | undefined; newest: number } {
  const known = client
    .prepare("select 1 from sqlite_master where name = '__drizzle_migrations'")
    .get();
  const row = known
    ? (client.prepare("select max(created_at) as at from __drizzle_migrations").get() as {
        at: number | null;
      })
    : undefined;
  const journal: { entries: { when: number }[] } = JSON.parse(
    readFileSync(join(MIGRATIONS, "meta", "_journal.json"), "utf8"),
  );
  return {
    current: row?.at === null || row === undefined ? undefined : Number(row.at),
    newest: Math.max(...journal.entries.map(({ when }) => when)),
  };
}

function update(client: Database.Database) {
  const { current = 0, newest } = versions(client);
  if (current > newest) {
    client.close();
    throw new DatabaseError(
      "Your data was last used by a newer version of RightThere. Install the newest version to open it.",
    );
  }
  const db = drizzle(client, { schema, casing: "snake_case" });
  if (current < newest) {
    // Off while migrating, because SQLite changes a table by rebuilding it.
    client.pragma("foreign_keys = OFF");
    migrate(db, { migrationsFolder: MIGRATIONS });
    if ((client.pragma("foreign_key_check") as unknown[]).length > 0) {
      throw new Error("The update left rows that belong to nothing.");
    }
  }
  client.pragma("foreign_keys = ON");
  return db;
}

const isDamaged = (error: unknown) =>
  error instanceof Database.SqliteError && /^SQLITE_(CORRUPT|NOTADB)/.test(error.code);

const copiesOf = (path: string) => join(dirname(path), "copies");

/** Newest first. The names hold the time, so they sort by it. */
export function listCopies(path: string): string[] {
  const folder = copiesOf(path);
  if (!existsSync(folder)) return [];
  const start = `${basename(path, ".db")}-`;
  return readdirSync(folder)
    .filter((name) => name.startsWith(start) && /-\d+\.db$/.test(name))
    .sort()
    .reverse()
    .map((name) => join(folder, name));
}

/** Copies the data while it stays in use, a little at a time, and keeps the newest few copies. */
export async function copyDatabase(
  client: Database.Database,
  path: string,
  signal?: AbortSignal,
): Promise<string> {
  await mkdir(copiesOf(path), { recursive: true, mode: 0o700 });
  const target = join(copiesOf(path), `${basename(path, ".db")}-${Date.now()}.db`);
  const part = `${target}.new`;
  try {
    await client.backup(part, {
      progress: () => {
        signal?.throwIfAborted();
        return 200;
      },
    });
    // A damaged copy must not push out a good one.
    await check(part, signal);
    renameSync(part, target);
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
  for (const old of listCopies(path).slice(COPIES)) await rm(old, { force: true });
  return target;
}

/** Makes a copy each day. The returned function ends that, also in the middle of a copy. */
export function copyDaily(
  db: Db,
  path: string,
  report: (line: string) => void,
): () => Promise<void> {
  const stop = new AbortController();
  let running = Promise.resolve();
  let busy = false;
  const look = () => {
    const last = Number(/-(\d+)\.db$/.exec(listCopies(path)[0] ?? "")?.[1] ?? 0);
    if (busy || Math.abs(Date.now() - last) < DAY_MS) return;
    busy = true;
    running = copyDatabase(db.$client, path, stop.signal)
      .then(
        () => {},
        (error: unknown) => {
          const code = error instanceof Error && "code" in error ? error.code : "unknown";
          if (!stop.signal.aborted) report(`The daily copy of the data failed: ${code}`);
        },
      )
      .finally(() => {
        busy = false;
      });
  };
  // Not at once, so that starting stays fast.
  const first = setTimeout(look, 60_000).unref();
  const timer = setInterval(look, LOOK_MS).unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    stop.abort();
    return running;
  };
}

async function newestGoodCopy(path: string): Promise<string | undefined> {
  for (const copy of listCopies(path)) {
    if (
      await check(copy).then(
        () => true,
        () => false,
      )
    ) {
      return copy;
    }
  }
  return undefined;
}

/** Reads a whole copy, which can take seconds, so it happens beside everything else. */
const CHECK = `
const { parentPort, workerData } = require("node:worker_threads");
const client = new (require(workerData.library))(workerData.path, { fileMustExist: true });
client.pragma("journal_mode = DELETE");
const result = client.pragma("quick_check(1)", { simple: true });
client.close();
parentPort.postMessage(result);
`;

function check(path: string, signal?: AbortSignal): Promise<void> {
  const library = createRequire(import.meta.url).resolve("better-sqlite3");
  return new Promise((resolve, reject) => {
    const worker = new Worker(CHECK, { eval: true, workerData: { library, path } });
    signal?.addEventListener("abort", () => void worker.terminate(), { once: true });
    worker.once("message", (result) =>
      result === "ok" ? resolve() : reject(new Error("The copy is damaged.")),
    );
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("The copy could not be checked.")));
  });
}

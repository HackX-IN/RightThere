import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  copyDaily,
  copyDatabase,
  DatabaseError,
  listCopies,
  openDatabase,
  openOwnData,
} from "../src/db.ts";
import { bots, messageFiles, messages, threads } from "../src/schema.ts";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rightthere-db-"));
  path = join(dir, "rightthere.db");
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

/** The data as an earlier version left it: with only the first four steps. */
function older(extra = ""): void {
  const folder = join(import.meta.dirname, "../drizzle");
  const journal = JSON.parse(readFileSync(join(folder, "meta/_journal.json"), "utf8"));
  const client = new Database(path);
  client.exec(
    "create table __drizzle_migrations (id integer primary key, hash text not null, created_at numeric)",
  );
  for (const { tag, when } of journal.entries.slice(0, 4)) {
    client.exec(readFileSync(join(folder, `${tag}.sql`), "utf8"));
    client
      .prepare("insert into __drizzle_migrations (hash, created_at) values (?, ?)")
      .run(tag, when);
  }
  client.exec(`insert into bots (id, name, name_key, engine, model, created_at)
    values ('b', 'Mira', 'mira', 'fake', 'm', 1); ${extra}`);
  client.close();
}
const names = (file: string) => {
  const client = new Database(file, { readonly: true });
  const found = client.prepare("select name from bots").pluck().all();
  client.close();
  return found;
};

it("copies the data before a new version changes it, and only then", async () => {
  const updating = vi.fn();
  (await openOwnData(path, updating)).$client.close();
  expect(updating).not.toHaveBeenCalled();
  expect(listCopies(path)).toEqual([]);

  rmSync(path);
  older();
  const db = await openOwnData(path, updating);
  expect(updating).toHaveBeenCalledOnce();
  const [copy = "", ...others] = listCopies(path);
  expect(others).toEqual([]);
  expect(names(copy)).toEqual(["Mira"]);
  db.$client.close();
  (await openOwnData(path, updating)).$client.close();
  expect(listCopies(path)).toHaveLength(1);
});

it("gives older data a place for files, and leaves its bots as they were", async () => {
  older(`insert into threads (id, title, kind) values ('t', 'Old', 'direct');
    insert into messages (id, thread_id, author, author_name, text, status)
      values (1, 't', 'owner', 'Owner', 'Hi', 'done')`);
  const db = await openOwnData(path);
  expect(db.select().from(bots).get()?.permission).toBe("auto");
  const file = { messageId: 1, position: 0, name: "a.png", type: "image/png" as const, size: 2 };
  db.insert(messageFiles)
    .values({ ...file, data: Buffer.from([1, 2]) })
    .run();
  db.delete(messages).run();
  expect(db.select().from(messageFiles).all()).toEqual([]);
  db.$client.close();
});

it("leaves the data as it was when the update fails", async () => {
  older("create index messages_status on bots (name)");
  const before = names(path);
  await expect(openOwnData(path)).rejects.toThrow(/left as it was\. A copy is at .+copies/);
  expect(names(path)).toEqual(before);
  const client = new Database(path);
  expect(
    client.prepare("select name from sqlite_master where name = 'approvals_status'").all(),
  ).toEqual([]);
  client.close();
});

it("does not go on with rows that belong to nothing", async () => {
  older(`pragma foreign_keys = off;
    insert into memories (id, bot_id, text, created_at) values ('m', 'gone', 'x', 1)`);
  await expect(openOwnData(path)).rejects.toThrow(DatabaseError);
});

it("refuses data from a newer version and does not touch it", async () => {
  const db = openDatabase(path);
  db.$client
    .prepare("insert into __drizzle_migrations (hash, created_at) values ('x', ?)")
    .run(Date.now() * 2);
  db.$client.close();
  await expect(openOwnData(path)).rejects.toThrow(/newer version of RightThere/);
  expect(listCopies(path)).toEqual([]);
});

it("names the newest good copy when the file is damaged", async () => {
  const db = openDatabase(path);
  const good = await copyDatabase(db.$client, path);
  db.$client.close();
  const bad = join(dir, "copies", `rightthere-${Date.now() + 1000}.db`);
  writeFileSync(bad, "not a database at all, but long enough to be read as one".repeat(100));
  writeFileSync(path, "not a database at all, but long enough to be read as one".repeat(100));
  const error = await openOwnData(path).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(DatabaseError);
  expect(String(error)).toContain(good);
  expect(String(error)).not.toContain(bad);

  rmSync(join(dir, "copies"), { recursive: true });
  await expect(openOwnData(path)).rejects.toThrow(/no good copy/);
});

it("copies while the data is written, and keeps the three newest", async () => {
  const db = openDatabase(path);
  const thread = db.insert(threads).values({ title: "Long", kind: "direct" }).returning().get();
  const add = () =>
    db
      .insert(messages)
      .values({
        threadId: thread.id,
        author: "owner",
        authorName: "Owner",
        status: "done",
        text: "x".repeat(4000),
      })
      .run();
  db.transaction(() => {
    for (let count = 0; count < 2000; count++) add();
  });
  for (let round = 0; round < 4; round++) {
    const writing = setInterval(add, 1);
    await copyDatabase(db.$client, path);
    clearInterval(writing);
  }
  expect(listCopies(path)).toHaveLength(3);
  expect(readdirSync(join(dir, "copies"))).toHaveLength(3);
  const copy = openDatabase(listCopies(path)[0] ?? "");
  expect(copy.select().from(messages).all().length).toBeGreaterThanOrEqual(2000);
  copy.$client.close();
  db.$client.close();
});

it("makes a copy once a day while it runs", async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "Date"],
  });
  const db = openDatabase(path);
  const report = vi.fn();
  const stop = copyDaily(db, path, report);
  await vi.advanceTimersByTimeAsync(61_000);
  await vi.waitFor(() => expect(listCopies(path)).toHaveLength(1));
  await vi.advanceTimersByTimeAsync(23 * 3_600_000);
  expect(listCopies(path)).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2 * 3_600_000);
  await vi.waitFor(() => expect(listCopies(path)).toHaveLength(2));
  await stop();
  expect(report).not.toHaveBeenCalled();
  db.$client.close();
});

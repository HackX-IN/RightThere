import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof openDatabase>;

export function openDatabase(path: string) {
  const client = new Database(path);
  client.pragma("journal_mode = WAL");
  const db = drizzle(client, { schema, casing: "snake_case" });
  // Off while migrating, because SQLite changes a table by rebuilding it.
  client.pragma("foreign_keys = OFF");
  migrate(db, { migrationsFolder: join(import.meta.dirname, "..", "drizzle") });
  client.pragma("foreign_keys = ON");
  return db;
}

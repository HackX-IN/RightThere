import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { ClaudeCliEngine } from "@rightthere/llm";
import { createApp } from "./app.ts";
import { Chat } from "./chat.ts";
import { openDatabase } from "./db.ts";
import { Events } from "./events.ts";
import { loadVaultKey, Vault } from "./vault.ts";

const dataDir = resolve(process.env.RIGHTTHERE_DATA_DIR ?? join(homedir(), ".rightthere"));
const port = Number(process.env.RIGHTTHERE_PORT ?? 8786);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Bad RIGHTTHERE_PORT.");

mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const db = openDatabase(join(dataDir, "rightthere.db"));
const vault = new Vault(
  db,
  loadVaultKey(db, { keyFile: process.env.RIGHTTHERE_VAULT_KEY_FILE, account: dataDir }),
);
const events = new Events();
const engines = { claude: new ClaudeCliEngine() };
const chat = new Chat(db, engines, events);

const webDir = join(import.meta.dirname, "../../web/dist");
const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
const app = createApp({
  services: { db, vault, chat, events, engines },
  token: loadToken(join(dataDir, "access-token")),
  hosts,
  ...(existsSync(webDir) && { webDir }),
  origins: hosts.map((host) => `http://${host}`),
  report: (line) => console.error(line),
});
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`RightThere is running on http://127.0.0.1:${port}. Data: ${dataDir}`);
  chat.resume();
});

let closing = false;
async function close(): Promise<void> {
  if (closing) return;
  closing = true;
  await chat.close();
  server.close();
  if ("closeAllConnections" in server) server.closeAllConnections();
  db.$client.close();
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
// The desktop app starts this as a child process and closes the channel to stop it.
process.once("disconnect", close);

function loadToken(path: string): string {
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString("base64url"), { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(path, 0o600);
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 32) throw new Error("The access token file is damaged. Delete it.");
  return token;
}

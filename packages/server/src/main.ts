import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { Chat } from "./chat.ts";
import { openDatabase } from "./db.ts";
import { Events } from "./events.ts";
import { createEngines } from "./providers.ts";
import { serverOrigin } from "./server-origin.ts";
import { SignIns } from "./sign-in.ts";
import { sourceOpener, ToolSettings } from "./tool-settings.ts";
import { Toolbox } from "./toolbox.ts";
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
const engines = createEngines(vault);
const signIns = new SignIns(vault);
const toolbox = new Toolbox(db, events, sourceOpener(vault, signIns, dataDir));
const toolSettings = new ToolSettings(db, vault, toolbox, signIns, dataDir);
const chat = new Chat(db, engines, events, toolbox);

const webDir = join(import.meta.dirname, "../../web/dist");
const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
const origins = hosts.map((host) => `http://${host}`);
// The address of an HTTPS proxy on this machine. The server itself never listens to the network.
const publicUrl = process.env.RIGHTTHERE_PUBLIC_URL;
if (publicUrl) {
  const origin = serverOrigin(publicUrl);
  if (!origin) throw new Error("RIGHTTHERE_PUBLIC_URL must be an https address without a path.");
  hosts.push(new URL(origin).host);
  origins.push(origin);
}
const token = loadToken(join(dataDir, "access-token"));
const app = createApp({
  services: { db, vault, chat, events, engines, toolbox, toolSettings, origins },
  token,
  hosts,
  ...(existsSync(webDir) && { webDir }),
  origins,
  report: (line) => console.error(line),
});
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`RightThere is running on http://127.0.0.1:${port}. Data: ${dataDir}`);
  chat.resume();
  // Only the desktop app is at the other end. It cannot trust a port that something else may hold.
  process.parentPort?.postMessage({ type: "ready", port, token });
});
server.once("error", (error: NodeJS.ErrnoException) => {
  console.error(`Could not listen on port ${port}: ${error.code}`);
  process.exit(error.code === "EADDRINUSE" ? 98 : 1);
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
process.parentPort?.once("message", () => void close().finally(() => process.exit(0)));

function loadToken(path: string): string {
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString("base64url"), { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(path, 0o600);
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 32) throw new Error("The access token file is damaged. Delete it.");
  return token;
}

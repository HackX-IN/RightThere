import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage } from "node:http";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Duplex } from "node:stream";
import { serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { createApp } from "./app.ts";
import { Apps, neverOf } from "./apps.ts";
import { BrowserTools } from "./browser.ts";
import { BROWSER_PATH, BrowserViews } from "./browser-view.ts";
import { Chat } from "./chat.ts";
import { CodeRunner } from "./code-runner.ts";
import { Control } from "./control.ts";
import { copyDaily, openOwnData } from "./db.ts";
import { Ears } from "./ears.ts";
import { Events } from "./events.ts";
import { Guide } from "./guide.ts";
import { Hands } from "./hands.ts";
import { LISTEN_PATH, Listening } from "./listening.ts";
import { meetJoiner } from "./meet.ts";
import { BotAccount } from "./meeting-account.ts";
import { Meetings, meetingTools } from "./meetings.ts";
import { Mouth } from "./mouth.ts";
import { Projects, projectTools } from "./projects.ts";
import { createEngines } from "./providers.ts";
import { Schedules, scheduleTools } from "./schedules.ts";
import { bots } from "./schema.ts";
import { Screen } from "./screen.ts";
import { serverOrigin } from "./server-origin.ts";
import { SignIns } from "./sign-in.ts";
import { refuse } from "./socket.ts";
import { Telegram } from "./telegram.ts";
import { addBuiltins, sourceOpener, ToolSettings } from "./tool-settings.ts";
import { Toolbox } from "./toolbox.ts";
import { Triggers } from "./triggers.ts";
import { decodeKey, Vault } from "./vault.ts";
import { VaultLock } from "./vault-lock.ts";
import { VoiceApprovals } from "./voice-approvals.ts";
import { Voices } from "./voices.ts";

const dataDir = resolve(process.env.RIGHTTHERE_DATA_DIR ?? join(homedir(), ".rightthere"));
const port = Number(process.env.RIGHTTHERE_PORT ?? 8786);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Bad RIGHTTHERE_PORT.");

// The port comes first: a second or newer copy must not touch the database of the one that runs.
let answer: (request: Request) => Response | Promise<Response> = () =>
  new Response(null, { status: 503 });
const server = serve({ fetch: (request) => answer(request), port, hostname: "127.0.0.1" });
await new Promise<void>((resolve) => {
  server.once("listening", resolve);
  server.once("error", (error: NodeJS.ErrnoException) => {
    console.error(`Could not listen on port ${port}: ${error.code}`);
    process.exit(error.code === "EADDRINUSE" ? 98 : 1);
  });
});

process.once("uncaughtException", (error) => {
  console.error(error);
  // The app shows this. Errors while starting are about files on this computer.
  if (!started) process.parentPort?.postMessage({ type: "failed", reason: error.message });
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 100);
});
let started = false;

mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const dataFile = join(dataDir, "rightthere.db");
const db = await openOwnData(dataFile, () => process.parentPort?.postMessage({ type: "updating" }));
const events = new Events();
const keyFile = process.env.RIGHTTHERE_VAULT_KEY_FILE;
const vault = new Vault(db, keyFile ? decodeKey(readFileSync(keyFile, "utf8")) : undefined);
const vaultLock = keyFile ? undefined : new VaultLock({ db, vault, events }, dataDir);
const engines = createEngines(vault);
const signIns = new SignIns(vault);
const browser = new BrowserTools(join(dataDir, "browser"), async (botId, query, signal) => {
  const bot = db.select({ engine: bots.engine }).from(bots).where(eq(bots.id, botId)).get();
  return engines[bot?.engine ?? ""]?.search?.(query, signal);
});
const browserViews = new BrowserViews(browser);
const nameOf = (botId: string) =>
  db.select({ name: bots.name }).from(bots).where(eq(bots.id, botId)).get()?.name ?? "A bot";
// Only the desktop app can draw over the screen.
const guide = process.parentPort && new Guide(process.parentPort, nameOf);
const apps =
  process.platform === "win32" || process.platform === "darwin"
    ? new Apps(undefined, undefined, (botId) => neverOf(db, botId), guide?.point, 6_000)
    : undefined;
const hands = new Hands();
const control = apps && new Control(events, hands.watch);
const screen =
  control &&
  new Screen({
    ...{ apps, hands, control, nameOf, point: guide?.point },
    askedAt: (threadId) => toolbox.askedAt(threadId),
  });
const builtins = {
  schedules: scheduleTools(db, () => schedules),
  browser,
  code: new CodeRunner(),
  ...(apps && { apps }),
  ...(screen && { screen }),
  meetings: meetingTools(() => meetings),
  projects: projectTools(() => projects),
};
const toolbox = new Toolbox(db, events, sourceOpener(vault, signIns, dataDir, builtins));
const toolSettings = new ToolSettings(db, vault, toolbox, signIns, dataDir);
await toolSettings.retireDirect();
const chat = new Chat(db, engines, events, toolbox);
if (control) chat.useControl(control);
if (screen) chat.useScreen(screen);
const schedules = new Schedules(db, chat, events);
const projects = new Projects(db, events, dataDir);
chat.useProjects((botId) => projects.notes(botId));
const triggers = new Triggers(db, chat, events, toolbox, () => origins[2] ?? origins[0] ?? "", {
  dataDir,
});
const ears = new Ears(join(dataDir, "models", "hearing"), () => events.changed());
const mouth = new Mouth(join(dataDir, "models", "supertonic-3"), () => events.changed());
const voices = new Voices(vault, fetch, mouth);
const telegram = new Telegram({ db, vault, chat, toolbox, events, ears, voices });
const listening = new Listening();
const account = new BotAccount(dataDir);
const meetings = new Meetings({
  db,
  chat,
  events,
  ears,
  voices,
  listening,
  account,
  tell: (botId, text) => telegram.tell(botId, text),
  projects: (botId) => projects.notes(botId),
  show: (botId, page) => browser.visit(botId, page),
  // The desktop app keeps the computer awake meanwhile, or the meeting would be lost to sleep.
  busy: (on) => process.parentPort?.postMessage({ type: "busy", on }),
  join: meetJoiner(undefined, account),
  thinks: true,
});
const addOwnTools = () => addBuiltins(db, toolbox, Object.keys(builtins));
await addOwnTools();
const reports: string[] = [];
const report = (line: string) => {
  console.error(line);
  reports.push(`${new Date().toISOString()} ${line}`);
  if (reports.length > 200) reports.shift();
};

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
  services: {
    db,
    vault,
    ...(vaultLock && { vaultLock }),
    chat,
    events,
    engines,
    toolbox,
    toolSettings,
    schedules,
    triggers,
    telegram,
    projects,
    ears,
    voices,
    voiceApprovals: new VoiceApprovals(db, toolbox),
    mouth,
    meetings,
    browser,
    browserViews,
    ...(apps && { apps }),
    ...(control && { control }),
    addBuiltins: addOwnTools,
    dataDir,
    reports,
    origins,
  },
  token,
  hosts,
  ...(existsSync(webDir) && { webDir }),
  origins,
  report,
});
const upgrades = new Map<string, Listening | BrowserViews>([
  [LISTEN_PATH, listening],
  [BROWSER_PATH, browserViews],
]);
server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
  const at = upgrades.get(request.url ?? "");
  if (at) at.upgrade(request, socket, head, { hosts, origins });
  else refuse(socket);
});
// One forgotten failure must not end every bot. Its message may hold content, so only its place is kept.
process.on("unhandledRejection", (reason) => {
  const place =
    reason instanceof Error ? reason.stack?.split("\n").find((line) => /^ +at /.test(line)) : "";
  report(`Unhandled ${reason instanceof Error ? reason.name : typeof reason}${place ?? ""}`);
});
answer = (request) => app.fetch(request);
started = true;
console.log(`RightThere is running on http://127.0.0.1:${port}. Data: ${dataDir}`);
browser
  .keepOnly(
    db
      .select({ id: bots.id })
      .from(bots)
      .all()
      .map((bot) => bot.id),
  )
  .catch(() => report("Browser data of a deleted bot could not be removed."));
const stopCopies = copyDaily(db, dataFile, report);
meetings.start();
if (vaultLock) chat.hold();
chat.resume();
void (vaultLock?.open() ?? Promise.resolve()).then(startWork);
// Only the desktop app is at the other end. It cannot trust a port that something else may hold.
process.parentPort?.postMessage({ type: "ready", port, token });

/** What may need a saved key. Without one the bots still chat, and say what they cannot reach. */
function startWork(): void {
  if (closing) return;
  chat.release();
  schedules.start();
  triggers.start();
  const connect = () => {
    telegram.start();
    // A server may have gained or changed tools while the app was closed. Nobody waits for this.
    void toolbox.refreshAll().then(() => toolbox.readyAccounts());
  };
  if (!vaultLock || vaultLock.state === "open") {
    connect();
    return;
  }
  // The owner may say yes later.
  const timer = setInterval(() => {
    if (vaultLock.state !== "open" && !closing) return;
    clearInterval(timer);
    if (!closing) connect();
  }, 1_000);
  timer.unref();
}

let closing = false;
async function close(): Promise<void> {
  if (closing) return;
  closing = true;
  schedules.stop();
  triggers.stop();
  telegram.close();
  browserViews.close();
  await stopCopies();
  await meetings.close();
  listening.close();
  await chat.close();
  // A CLI that was started ahead has its instructions in a temporary file.
  await Promise.all(Object.values(engines).map((engine) => engine?.close?.()));
  server.close();
  if ("closeAllConnections" in server) server.closeAllConnections();
  db.$client.close();
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
// The desktop app asks what is due before it quits, and then says to close.
process.parentPort?.on("message", ({ data }) => {
  if (guide?.heard(data)) return;
  if (data === "due") {
    process.parentPort?.postMessage({ type: "due", due: schedules.nextDue() });
  } else void close().finally(() => process.exit(0));
});

function loadToken(path: string): string {
  // An empty file is what a power cut can leave of the first start.
  if (!existsSync(path) || statSync(path).size === 0) {
    const part = `${path}.new`;
    writeFileSync(part, randomBytes(32).toString("base64url"), { mode: 0o600, flush: true });
    renameSync(part, path);
  }
  if (process.platform !== "win32") chmodSync(path, 0o600);
  const token = readFileSync(path, "utf8").trim();
  if (token.length < 32) throw new Error("The access token file is damaged. Delete it.");
  return token;
}

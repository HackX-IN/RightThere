import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, inject } from "vitest";
import { launchBrowser } from "../../server/src/chrome.ts";
import type { ToolInfo, ToolSource } from "../../server/src/tool-source.ts";
import { type Script, start, TOKEN } from "../../server/test/helpers.ts";
import { listen, type World } from "../../server/test/serve.ts";
import { VOICE_FILE } from "./build.ts";

export { TOKEN, untilAborted } from "../../server/test/helpers.ts";

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
export type Page = Awaited<ReturnType<Browser["newPage"]>>;

let starting: Promise<Browser> | undefined;
const cleanUps: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  const problems: unknown[] = [];
  for (const cleanUp of cleanUps.splice(0).reverse()) {
    await cleanUp().catch((error) => problems.push(error));
  }
  if (problems.length > 0) throw problems[0];
});
afterAll(async () => {
  await (await starting)?.close();
  starting = undefined;
});

/** What a source of tools did, for a test that must know whether anything ran. */
export function mailbox(): ToolSource & { sent: unknown[] } {
  const send: ToolInfo = {
    name: "send_email",
    description: "Sends an email.",
    inputSchema: { type: "object", properties: { to: { type: "string" } }, required: ["to"] },
    changes: true,
  };
  const sent: unknown[] = [];
  return {
    sent,
    list: async () => [send],
    call: async (_tool, input) => {
      sent.push(input);
      return { text: "Sent." };
    },
    close: async () => {},
  };
}

export interface Options {
  /** Names of bots that exist at the start, each with a chat. */
  bots?: string[];
  reply?: Script;
  source?: ToolSource;
  parts?: Parameters<typeof start>[6];
  /** Keeps the data in a file, so that a second server can go on with it. */
  path?: string;
  /** Opens the sign-in page instead of the app. */
  signedOut?: boolean;
  width?: number;
  height?: number;
}

const key = Buffer.alloc(32, 7);

/** The real server around a scripted engine. */
export async function serveWorld(options: Options = {}, port = 0) {
  const source = options.source;
  const world: World = start(
    options.reply ??
      async function* () {
        yield "Hello from the bot.";
      },
    options.path,
    key,
    async () => {
      if (!source) throw new Error("This test has no tools.");
      return source;
    },
    undefined,
    undefined,
    options.parts,
  );
  // The helper calls its engine "fake", and the app shows only the names it knows.
  const { engines } = world;
  delete engines.fake;
  engines.claude = world.engine;
  const server = await listen(world, inject("webDir"), port);
  return { ...world, ...server };
}

export type Served = Awaited<ReturnType<typeof serveWorld>>;

/** Chrome does not know this rule of the viewer yet; the browsers that do, obey it. */
const EXPECTED = /directive 'webrtc'/;

/** A new window on a server. Any error in its console fails the test, unless `allowed` names it. */
export async function openPage(world: Served, options: Options = {}, allowed?: RegExp) {
  starting ??= launchBrowser({
    headless: true,
    // A made-up microphone, for the calls.
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      // Without this, Chrome on a Mac cannot read the file below and hears silence.
      ...(process.platform === "darwin" ? ["--disable-features=AudioServiceSandbox"] : []),
      `--use-file-for-fake-audio-capture=${join(inject("webDir"), VOICE_FILE)}`,
    ],
  });
  const context = await (await starting).newContext({
    viewport: { width: options.width ?? 1200, height: options.height ?? 800 },
    // Movement would only make the tests wait.
    reducedMotion: "reduce",
    acceptDownloads: true,
  });
  // Long enough for a slow moment while the other journeys run beside this one.
  context.setDefaultTimeout(15_000);
  const errors: string[] = [];
  await context.addInitScript(
    ([name, token]) => {
      if (token && location.pathname !== "/viewer") localStorage.setItem(name ?? "", token);
    },
    ["access-key", options.signedOut ? "" : TOKEN],
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  cleanUps.push(async () => {
    await context.close();
    expect(errors.filter((error) => !EXPECTED.test(error) && !allowed?.test(error))).toEqual([]);
  });
  await page.goto(world.url);
  return page;
}

/** A server with bots, each with a chat, and a window that shows the first chat. */
export async function openApp(options: Options = {}, allowed?: RegExp) {
  const world = await serveWorld(options);
  cleanUps.push(() => world.close());
  const ids: Record<string, { botId: string; threadId: string }> = {};
  for (const name of options.bots ?? ["Kit"]) {
    const botId = (await world.api.bots.create({ name, engine: "claude", model: "sonnet" })).id;
    await world.api.bots.setPermission({ id: botId, permission: "auto" });
    const threadId = (await world.api.threads.create({ title: name, botIds: [botId] })).id;
    ids[name] = { botId, threadId };
  }
  const page = await openPage(world, options, allowed);
  return { ...world, page, ids };
}

/** Opens the settings, or another entry of the menu. */
export async function openSettings(page: Page, section?: string) {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog");
  if (section) await dialog.getByRole("button", { name: section, exact: true }).click();
  return dialog;
}

export const composer = (page: Page) => page.getByRole("combobox", { name: /^Message / });
export const log = (page: Page) => page.getByRole("log", { name: "Messages" });

export async function say(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

/** A folder that is gone after the test. */
export async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "rightthere-e2e-data-"));
  cleanUps.push(() => rm(path, { recursive: true, force: true }));
  return path;
}

/** What the newest message in a prompt says, and which bot has to answer it. */
export function asked(prompt: string): { text: string; bot: string } {
  const bodies = [...prompt.matchAll(/<(message-[0-9a-f]+) from="[^"]*">\n([\s\S]*?)\n<\/\1>/g)];
  return {
    text: bodies.at(-1)?.[2] ?? "",
    bot: /Write (.+)'s next message/.exec(prompt)?.[1] ?? "",
  };
}

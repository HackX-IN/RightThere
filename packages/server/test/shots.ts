// Takes the website's pictures of the app: `pnpm --filter @rightthere/web build`, then
// `node packages/server/test/shots.ts [names]`. The real app and server, with made-up people and scripted replies.
// Each picture is taken light and dark. Needs Chrome and `cwebp`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desc, eq } from "drizzle-orm";
import { writeVoice } from "../../web/e2e/voice.ts";
import { launchBrowser } from "../src/chrome.ts";
import {
  approvals,
  auditLog,
  meetings,
  messages,
  threads,
  toolSources,
  tools,
} from "../src/schema.ts";
import { start, TOKEN } from "./helpers.ts";
import { listen } from "./serve.ts";

const root = join(import.meta.dirname, "../../..");
const assets = join(root, "website/assets");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const MINUTE = 60_000;

const world = start(
  async function* ({ prompt }, signal) {
    const asked = prompt.slice(-400);
    if (/afternoon/.test(asked)) {
      return yield "Ana calls at three and the museum tickets go on sale at five. I can remind you ten minutes before.";
    }
    if (/shopping list/.test(asked)) {
      const row = world.db.select().from(messages).orderBy(desc(messages.id)).get();
      const on = (tool: string, input: Record<string, unknown>) =>
        world.services.toolbox.work.start(row?.threadId ?? "", {
          messageId: row?.id ?? 0,
          botId: row?.botId ?? "",
          bot: "Byte",
          source: "apps",
          tool,
          input,
        });
      on("open", { program: "Notes" })("done", "");
      on("read", { title: "Notes" })("done", "");
      on("click", { name: "New Note", title: "Notes" })("done", "");
      on("fill", { title: "Notes" });
      await new Promise((resolve) => signal?.addEventListener("abort", resolve));
    }
    yield "Done.";
  },
  undefined,
  undefined,
  async () => ({ list: async () => [], call: async () => ({ text: "" }), close: async () => {} }),
  undefined,
  undefined,
  { hearing: { ready: () => true, transcribe: async () => "What does my afternoon look like?" } },
);
const { api, db, engine, engines } = world;
delete engines.fake;
engines.claude = Object.assign(engine, {
  models: async () => [{ id: "sonnet", label: "Sonnet 5.6", accepts: ["image", "pdf"] }],
});
Object.assign(world.ears, {
  state: () => ({ ready: true, loading: false, problem: "", done: 1, total: 1 }),
  ready: () => true,
  transcribe: async () => "What does my afternoon look like?",
});
const silence = { pcm: Buffer.alloc(16_000 * 2 * 20), rate: 16_000 };
Object.assign(world.mouth, { ready: () => true, keepsUp: () => true, speak: async () => silence });

const bot = async (name: string, avatar: string, role: string) =>
  (await api.bots.create({ name, avatar, role, engine: "claude", model: "sonnet" })).id;
const scout = await bot("Scout", "fox:#ff8534", "You find things out.");
const quill = await bot("Quill", "bunny:#ff5f9e", "You write and edit.");
const tempo = await bot("Tempo", "chick:#f7bb32", "You plan the day.");
const byte = await bot("Byte", "robot:#3d8bff", "You do things on the computer.");
const sage = await bot("Sage", "sprout:#55c75c", "You attend meetings.");
const tally = await bot("Tally", "bear:#19c2a5", "You work with numbers.");
const names = new Map([
  [scout, "Scout"],
  [quill, "Quill"],
  [tempo, "Tempo"],
  [byte, "Byte"],
  [sage, "Sage"],
  [tally, "Tally"],
]);
type Line = [botId: string | null, text: string, steps?: [source: string, tool: string][]];

/** The chats the owner has seen, or each would carry a dot. */
const read: Record<string, number> = {};

/** A chat that ended `ago` minutes ago. Returns the id of its last message. */
async function chat(title: string, botIds: string[], ago: number, lines: Line[]) {
  const { id } = await api.threads.create({ title, botIds });
  let last = 0;
  for (const [index, [botId, text, steps = []]] of lines.entries()) {
    last = db
      .insert(messages)
      .values({
        ...{ threadId: id, author: botId ? "bot" : "owner", botId, text, status: "done" },
        authorName: names.get(botId ?? "") ?? "You",
        createdAt: Date.now() - (ago + lines.length - index) * MINUTE,
        steps: steps.map(([source, tool]) => ({ source, tool, about: "", status: "done" })),
      } as typeof messages.$inferInsert)
      .returning()
      .get().id;
  }
  // The list of chats goes by this, and making a chat counts as new.
  db.update(threads)
    .set({ updatedAt: Date.now() - ago * MINUTE })
    .where(eq(threads.id, id))
    .run();
  read[id] = last;
  return { id, last };
}

const numbers = await chat("Tally", [tally], 58, [
  [null, "Where did my money go this autumn?"],
  [
    tally,
    `December was the expensive month, and it was the flights. Food hardly moves.

\`\`\`chart
{"title":"Spending by month","type":"bar","labels":["Aug","Sep","Oct","Nov","Dec"],"series":[{"name":"Travel","values":[320,410,180,260,540]},{"name":"Food","values":[410,390,430,402,470]}]}
\`\`\``,
  ],
]);
const notes = await chat("Sage", [sage], 44, [
  [null, "Join the budget call at ten and speak for me."],
  [sage, "I am in. I know your notes and what you decided."],
]);
const program = await chat("Byte", [byte], 31, [
  [null, "Is the build green again?"],
  [byte, "Yes, since 9:40. It was the one slow test.", [["browser", "read"]]],
]);
const day = await chat("Tempo", [tempo], 22, [
  [null, "Good morning! What is first?"],
  [tempo, "The dentist at nine. Leave by 8:35, the tram is slow today."],
]);
const team = await chat("Lisbon trip", [scout, tally, quill], 9, [
  [null, "Scout, find a train for Friday. Tally, check the budget. Quill, two lines for Ana."],
  [scout, "The **9:12** is 24 euros, direct, with seats left.", [["browser", "search"]]],
  [tally, "That fits. 156 euros are left for the weekend."],
  [quill, "“Friday, 11:58, platform 4. I am bringing the good coffee.”"],
]);
const main = await chat("Scout", [scout], 2, [
  [null, "I need to be in Lisbon on Friday before lunch. Tell Ana when I arrive."],
  [
    scout,
    `Two trains make it. I would take the first: cheaper, and no change.

| Train | Leaves | Arrives | Price |
| --- | --- | --- | --- |
| **IC 512** | 9:12 | 11:58 | 24 € |
| AP 121 | 9:30 | 12:20 | 31 € |

The email to Ana is ready. It goes out when you allow it.`,
    [
      ["browser", "search"],
      ["gmail", "search_messages"],
    ],
  ],
]);
const mail = db
  .insert(toolSources)
  .values({ name: "gmail", kind: "mcp", target: "https://gmailmcp.googleapis.com/mcp/v1" })
  .returning()
  .get();
db.insert(tools)
  .values({
    ...{ sourceId: mail.id, name: "send_email", description: "Send an email." },
    ...{ changes: true, rule: "ask", inputSchema: { type: "object" }, fingerprint: "send_email" },
  })
  .run();
await api.tools.setBot({ id: mail.id, botId: scout, on: true });
db.insert(approvals)
  .values({
    ...{ threadId: main.id, messageId: main.last, botId: scout, sourceId: mail.id },
    ...{ source: "gmail", tool: "send_email", fingerprint: "send_email" },
    input: {
      to: "ana@example.com",
      subject: "Friday",
      body: "Hi Ana, I arrive at 11:58 on platform 4. See you at the station!",
    },
    seen: { conversation: "as it was" },
    expiresAt: Date.now() + 29.5 * MINUTE,
  })
  .run();

const url = "https://meet.google.com/abc-defg-hij";
const said = [
  ["Ana", "Good morning. Is the museum day still in the budget?"],
  ["Sage", "It is. We are two hundred under, so there is room for it."],
  ["Ana", "Lovely. And which day did we say?"],
  ["Sage", "Thursday. You moved it from Wednesday, because of the rain."],
  ["Ana", "Right! Then I book the tickets now."],
  ["Sage", "Perfect. I will put that in the notes, with your name on it."],
].map(([from = "", text = ""], index) => ({
  from,
  text,
  at: Date.now() - (6 - index) * 9_000,
}));
const meeting = {
  ...{ botId: sage, title: "Trip budget", url, speaks: true, transcript: said },
  startsAt: Date.now() - 4 * MINUTE,
};

const weekdays = { repeat: "weekly" as const, days: [1, 2, 3, 4, 5] };
for (const [botId, title, task, time] of [
  [tempo, "Morning plan", "Look at my calendar and mail, then plan the day.", "07:30"],
  [tally, "Yesterday in numbers", "Sum up yesterday's spending in three points.", "08:00"],
  [scout, "News on my topics", "Find what is new, with sources.", "12:00"],
] as const) {
  await api.schedules.add({
    ...{ botId, title, task, zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    rule: { ...weekdays, time },
  });
}
db.insert(auditLog)
  .values(
    (
      [
        ["Scout", "browser", "search", "allowed", "done"],
        ["Quill", "gmail", "create_draft", "allowed", "done"],
        ["Byte", "apps", "open", "allowed", "done"],
        ["Quill", "gmail", "trash_thread", "declined", "none"],
        ["Tempo", "calendar", "create_event", "approved", "done"],
        ["Scout", "gmail", "send_email", "asked", "none"],
      ] as const
    ).map(([name, source, tool, decision, result], index) => ({
      ...{ bot: name, source, tool, decision, result, by: "rule" },
      at: Date.now() - (40 - index * 6) * MINUTE,
    })),
  )
  .run();

const served = await listen(world, join(root, "packages/web/dist"));
const temp = mkdtempSync(join(tmpdir(), "rightthere-shots-"));
writeVoice(join(temp, "voice.wav"));
const browser = await launchBrowser({
  headless: true,
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${join(temp, "voice.wav")}`,
    "--mute-audio",
    ...(process.platform === "darwin" ? ["--disable-features=AudioServiceSandbox"] : []),
  ],
});
type Page = Awaited<ReturnType<typeof browser.newPage>>;
interface Shot {
  name: string;
  at: string;
  size?: [width: number, height: number];
  /** Only this part, on nothing, as the desktop app shows it over other programs. */
  alone?: string;
  /** Only the open page of the settings, without their menu. */
  page?: true;
  act?: (page: Page) => Promise<unknown>;
}
const settings = (section: string) => async (page: Page) => {
  await page.keyboard.press("ControlOrMeta+,");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: section, exact: true }).click();
};
/** Presses the keys to talk, and waits until the panel says `words`. */
const talk = (words: string) => async (page: Page) => {
  await page.evaluate(() => localStorage.setItem("talk-keys", "Control+Shift+Space"));
  await page.reload();
  await page.getByRole("combobox").first().waitFor();
  await wait(800);
  await page.keyboard.press("Control+Shift+Space");
  const panel = page.getByRole("region", { name: "Talk" });
  await panel.getByText(words).waitFor({ timeout: 12_000 });
};
const WIDE: Shot[] = [
  { name: "app", at: main.id, size: [1280, 800] },
  { name: "app-small", at: main.id, size: [390, 720] },
  { name: "approval", at: main.id },
  { name: "listening", at: day.id, alone: "Talk", act: talk("Listening") },
  { name: "talk", at: day.id, alone: "Talk", act: talk("Ana calls") },
  {
    name: "programs",
    at: program.id,
    size: [760, 640],
    act: async (page) => {
      await page.getByRole("combobox").first().fill("Put my shopping list into Notes.");
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: /4 steps/ }).click();
    },
  },
  {
    name: "meeting",
    at: notes.id,
    act: async (page) => {
      db.insert(meetings)
        .values({ ...meeting, status: "live" })
        .run();
      await page.reload();
      await page.getByRole("button", { name: "Open", exact: true }).click();
      await page.getByText("with your name on it").first().waitFor();
    },
  },
  { name: "charts", at: numbers.id, size: [760, 690] },
  { name: "group", at: team.id, size: [760, 670] },
  { name: "connect", at: main.id, size: [1000, 680], page: true, act: settings("Connectors") },
  { name: "schedule", at: main.id, size: [1000, 680], page: true, act: settings("Schedules") },
  { name: "activity", at: main.id, size: [1000, 680], page: true, act: settings("Activity") },
];
/** The same on a phone, where the wide ones would be too small to read. */
const SMALL: Record<string, number> = {
  ...{ programs: 520, meeting: 700, charts: 560, group: 640 },
};
const SHOTS: Shot[] = [
  ...WIDE,
  ...WIDE.flatMap((one): Shot[] => {
    const height = SMALL[one.name];
    return height ? [{ ...one, name: `${one.name}-small`, size: [390, height] }] : [];
  }),
];

try {
  for (const { name, at, size: [width, height] = [760, 600], page: inside, alone, act } of SHOTS) {
    if (process.argv.length > 2 && !process.argv.includes(name)) continue;
    for (const theme of ["light", "dark"] as const) {
      const context = await browser.newContext({
        viewport: { width, height },
        ...{ deviceScaleFactor: 2, colorScheme: theme, reducedMotion: "reduce", locale: "en-GB" },
      });
      context.setDefaultTimeout(6_000);
      await context.addInitScript(
        ([key = "", seen = ""]) => {
          localStorage.setItem("access-key", key);
          localStorage.setItem("seen-messages", seen);
          localStorage.setItem("suggestions", "off");
        },
        [TOKEN, JSON.stringify(read)],
      );
      const page = await context.newPage();
      await page.goto(`${served.url}/#/chat/${at}`);
      page.on("pageerror", (error) => console.error(name, error.message));
      await wait(1_500);
      try {
        await act?.(page);
      } catch (error) {
        console.error(name, theme, String(error).slice(0, 600));
      }
      await wait(900);
      const file = join(temp, `${name}-${theme}.png`);
      if (alone) {
        const part = `[aria-label="${alone}"]`;
        await page.addStyleTag({
          content: `html, body { background: none !important } body * { visibility: hidden } ${part}, ${part} * { visibility: visible }`,
        });
        // With room for the rings around a bot that listens.
        const box = await page.locator(part).boundingBox();
        if (!box) throw new Error(`${alone} is not there`);
        const clip = {
          x: box.x - 12,
          y: box.y - 14,
          width: box.width + 24,
          height: box.height + 18,
        };
        await page.screenshot({ path: file, clip, omitBackground: true });
      } else {
        const clip = { x: 241, y: 34, width: 720, height: 470 };
        await page.screenshot({ path: file, ...(inside && { clip }) });
      }
      execFileSync(
        "cwebp",
        ["-quiet", "-q", "86", file, "-o", join(assets, `${name}-${theme}.webp`)],
        { timeout: 30_000 },
      );
      db.delete(meetings).where(eq(meetings.title, meeting.title)).run();
      await context.close();
    }
    console.log(name);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
  await browser.close();
  await served.close();
}
process.exit();

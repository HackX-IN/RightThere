/**
 * Runs the built app with made-up bots and scripted replies, to look at the screens without using
 * anyone's plan: `node packages/server/test/preview.ts`. Everything is in memory.
 * `--empty` shows the first run, and `--new` the app right after it.
 */
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.ts";
import { BrowserTools } from "../src/browser.ts";
import { CodeRunner } from "../src/code-runner.ts";
import { createEngines } from "../src/providers.ts";
import { scheduleTools } from "../src/schedules.ts";
import {
  approvals,
  artifacts,
  auditLog,
  meetings,
  messages,
  scheduleRuns,
  telegramBots,
  toolSources,
  tools,
} from "../src/schema.ts";
import { addBuiltins, sourceOpener } from "../src/tool-settings.ts";
import { start } from "./helpers.ts";

const port = Number(process.argv[2] ?? 8799);
const token = "preview-key-that-opens-only-this-made-up-data";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let tried = false;
const world = start(
  async function* ({ prompt }) {
    await wait(1500);
    if (/fail/i.test(prompt.slice(-200))) throw new Error("scripted");
    const reply =
      "Here is the short version.\n\n1. **Trains** leave every hour.\n2. The *9:12* is the quiet one.\n\n| Train | Price |\n| --- | --- |\n| 9:12 | 24 |\n| 10:12 | 31 |\n\nShall I keep looking?";
    if (/halfway/i.test(prompt.slice(-200)) && !tried) {
      tried = true;
      yield "FIRST TRY ";
      await wait(500);
      throw new Error("scripted");
    }
    for (const part of reply.match(/.{1,6}/gs) ?? []) {
      await wait(60);
      yield part;
    }
  },
  undefined,
  undefined,
  (row) => sourceOpener(world.vault, world.signIns, "", builtins)(row),
  undefined,
  undefined,
  { hearing: { ready: () => true, transcribe: async () => "Which train should I take?" } },
);
const isNew = process.argv.includes("--new");
if (!isNew) {
  Object.assign(world.services.ears, {
    state: () => ({ ready: true, loading: false, problem: "", done: 1, total: 1 }),
  });
}
const builtins = {
  schedules: scheduleTools(world.db, () => world.schedules),
  browser: new BrowserTools(join(import.meta.dirname, "../../../node_modules/.preview-browser")),
  code: new CodeRunner(),
};
const { services, api, db, vault, engine, engines } = world;
// The helper names its engine "fake"; the app expects a real name.
delete engines.fake;
Object.assign(engines, createEngines(vault), { claude: engine });
const bot = async (name: string, avatar: string, role = "") =>
  (await api.bots.create({ name, avatar, role, engine: "claude", model: "sonnet" })).id;

if (isNew) {
  const kit = await bot("Kit", '{"kind":"cat","color":"#8f6bff"}');
  await api.threads.create({ title: "Kit", botIds: [kit] });
  await addBuiltins(db, services.toolbox, Object.keys(builtins));
} else if (!process.argv.includes("--empty")) {
  const mira = await bot(
    "Mira",
    "fox:#ff8534",
    "You plan trips. Short answers, always with prices.",
  );
  const otto = await bot("Otto", "robot:#3d8bff", "You keep an eye on the numbers.");
  const june = await bot("June", "bunny:#d05cf0");
  const say = async (threadId: string, rows: [string | null, string, string?][]) => {
    let at = Date.now() - rows.length * 60_000 - 3_600_000;
    for (const [botId, text, status = "done"] of rows) {
      at += 60_000;
      const name = { [mira]: "Mira", [otto]: "Otto", [june]: "June" }[botId ?? ""] ?? "You";
      const [row] = await db
        .insert(messages)
        .values({
          threadId,
          author: botId ? "bot" : "owner",
          botId,
          authorName: name,
          text,
          status: status as "done",
          createdAt: at,
          ...(status === "failed" && { error: "usage_limit" }),
        } as typeof messages.$inferInsert)
        .returning();
      if (text.startsWith("I made") && row) {
        for (const [kind, title, content] of [
          [
            "chart",
            "Spending by month",
            JSON.stringify({
              type: "bar",
              labels: ["Aug", "Sep", "Oct", "Nov", "Dec"],
              series: [
                { name: "Travel", values: [320, 410, 180, 260, 540] },
                { name: "Food", values: [410, 390, 430, 402, 470] },
              ],
            }),
          ],
          [
            "chart",
            "Steps this week",
            JSON.stringify({
              type: "line",
              labels: ["Mon", "Tue", "Wed", "Thu", "Fri"],
              series: [{ name: "Steps", values: [5200, 8100, 6400, 9800, 7300] }],
            }),
          ],
          [
            "chart",
            "Where the money went",
            JSON.stringify({
              type: "pie",
              labels: ["Rent", "Food", "Travel", "Fun"],
              series: [{ name: "Euros", values: [820, 470, 540, 130] }],
            }),
          ],
          ["table", "Trains to Lisbon", "Train,Leaves,Price\nIC 512,09:12,24\nAP 121,10:12,31"],
          [
            "html",
            "Packing list",
            "<h1>Packing</h1><button onclick=\"this.textContent='Clicked'\">Try me</button>",
          ],
        ] as const) {
          await db
            .insert(artifacts)
            .values({ threadId, messageId: row.id, kind, title, content } as never);
        }
      }
    }
  };
  const failed = await api.threads.create({ title: "June", botIds: [june] });
  await say(failed.id, [
    [null, "Can you sum up my week?"],
    [june, "", "failed"],
  ]);
  const group = await api.threads.create({ title: "Lisbon trip", botIds: [mira, otto, june] });
  await say(group.id, [
    [null, "@Mira find a train for Friday. @Otto check it against my budget."],
    [mira, "The 9:12 on Friday is 24 euros and has free seats."],
    [otto, "That fits. You have 180 euros left for travel this month."],
    [june, "I put it on your list."],
  ]);
  const direct = await api.threads.create({ title: "Mira", botIds: [mira] });
  await say(direct.id, [
    [null, "I want to be in Lisbon on Friday before lunch."],
    [
      mira,
      "Two trains get you there in time.\n\n- **IC 512**, 9:12, 24 euros, arrives 11:58\n- **AP 121**, 10:12, 31 euros, arrives 12:40\n\nI would take the first one. See [the timetable](https://example.com/timetable?day=friday).",
    ],
    [null, "Good. Show me what I spent this year too."],
    [mira, "I made a chart, a table of the trains and a packing list."],
  ]);
  const mail = db
    .insert(toolSources)
    .values({ name: "gmail", kind: "mcp", target: "https://gmailmcp.googleapis.com/mcp/v1" })
    .returning()
    .get();
  for (const [name, description, changes, rule] of [
    ["search_messages", "Find emails by words, sender or date.", false, "allow"],
    ["read_message", "Read one email in full.", false, "ask"],
    ["send_email", "Send an email from your account.", true, "ask"],
  ] as const) {
    db.insert(tools)
      .values({
        sourceId: mail.id,
        name,
        description,
        changes,
        rule,
        inputSchema: { type: "object" },
        fingerprint: name,
      })
      .run();
  }
  await api.tools.setBot({ id: mail.id, botId: mira, on: true });
  await say(direct.id, [
    [null, "Send Ana my arrival time."],
    [mira, "The email to Ana is ready. It goes out when you allow it."],
  ]);
  const last = db.select().from(messages).all().at(-1);
  const ask = {
    threadId: direct.id,
    messageId: last?.id ?? 0,
    botId: mira,
    sourceId: mail.id,
    source: "gmail",
    expiresAt: Date.now() + 1_800_000,
  };
  db.insert(approvals)
    .values([
      {
        ...ask,
        tool: "search_messages",
        fingerprint: "search_messages",
        status: "done",
        input: { query: "from:ana lisbon" },
      },
      {
        ...ask,
        tool: "send_email",
        fingerprint: "send_email",
        input: {
          to: "ana@example.com",
          subject: "Friday",
          body: "Hi Ana,\n\nI arrive at 11:58 with the IC 512. See you at the station!",
        },
      },
    ])
    .run();
  const log = { bot: "Mira", source: "gmail", by: "rule" };
  db.insert(auditLog)
    .values([
      { ...log, tool: "search_messages", decision: "allowed", result: "done" },
      { ...log, tool: "send_email", decision: "declined", result: "none" },
      { ...log, tool: "send_email", decision: "approved", result: "unknown" },
      { ...log, tool: "send_email", decision: "asked", result: "none" },
    ])
    .run();
  const rule = { repeat: "weekly" as const, days: [1, 2, 3, 4, 5], time: "08:00" };
  const plan = await api.schedules.add({
    botId: otto,
    title: "Morning numbers",
    task: "Sum up yesterday's spending in three points.",
    rule,
    zone: "Europe/Berlin",
  });
  db.insert(scheduleRuns)
    .values([
      { scheduleId: plan.id, outcome: "missed" },
      { scheduleId: plan.id, outcome: "ran", messageId: 2 },
    ])
    .run();
  db.insert(telegramBots)
    .values([{ botId: mira, username: "mira_there_bot" }, { username: "my_team_bot" }])
    .run();
  services.telegram.allow(504211873, "Sam");
  const url = "https://meet.google.com/abc-defg-hij";
  const now = Date.now();
  const transcript = [
    { from: "Someone", text: "Good morning. Shall we start with the budget?" },
    { from: "Someone", text: "Yes. We are two hundred under, so the museum day fits." },
    { from: "Someone", text: "Then I book the tickets today, before the price goes up." },
  ].map((line, index) => ({ ...line, at: now - (4 - index) * 20_000 }));
  db.insert(meetings)
    .values([
      {
        botId: otto,
        title: "Weekly planning",
        url,
        startsAt: now - 90_000,
        status: "live",
        transcript,
      },
      { botId: mira, title: "Trip check-in", url, startsAt: now + 86_400_000 },
      {
        botId: mira,
        title: "Kick-off",
        url,
        startsAt: now - 6 * 86_400_000,
        status: "ended",
        transcript,
      },
    ])
    .run();
  await addBuiltins(db, services.toolbox, Object.keys(builtins));
  await api.memories.add({ botId: mira, text: "Prefers to arrive before noon." });
  await api.memories.add({ botId: mira, text: "Travels with hand luggage only." });
  await api.skills.save({
    name: "Weekly report",
    description: "When asked for a summary of the week",
    body: "Three points, most important first.",
  });
}

const hosts = [`127.0.0.1:${port}`];
const app = createApp({
  services: { ...services, origins: [`http://127.0.0.1:${port}`] },
  token,
  hosts,
  origins: hosts.map((host) => `http://${host}`),
  webDir: join(import.meta.dirname, "../../web/dist"),
  report: (line) => console.error(line),
});
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () =>
  console.log(`http://127.0.0.1:${port} key: ${token}`),
);
server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) =>
  services.calls.upgrade(request, socket, head, {
    hosts,
    origins: hosts.map((host) => `http://${host}`),
  }),
);

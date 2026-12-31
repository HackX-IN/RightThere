/**
 * Runs the built app with made-up bots and scripted replies, to look at the screens without using
 * anyone's plan: `node packages/server/test/preview.ts`. Everything is in memory.
 * `--empty` shows the first run, and `--new` the app right after it. `--long` adds names, chats and
 * code that test the layout. `--dist=<folder>` serves another build than `packages/web/dist`.
 */
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { serve } from "@hono/node-server";
import { and, asc, desc, eq } from "drizzle-orm";
import { createApp } from "../src/app.ts";
import { BrowserTools } from "../src/browser.ts";
import { BrowserViews } from "../src/browser-view.ts";
import { CodeRunner } from "../src/code-runner.ts";
import { RULE_SYSTEM } from "../src/owner-rules.ts";
import { createEngines } from "../src/providers.ts";
import { scheduleTools } from "../src/schedules.ts";
import {
  approvals,
  artifacts,
  auditLog,
  meetings,
  messageFiles,
  messages,
  scheduleRuns,
  skillDrafts,
  telegramBots,
  toolSources,
  tools,
} from "../src/schema.ts";
import { addBuiltins, sourceOpener } from "../src/tool-settings.ts";
import { fakeWindow } from "./fake-window.ts";
import { start } from "./helpers.ts";
import { madeUpPdf, madeUpPhoto } from "./made-up-files.ts";

const RICH = `## Lisbon in three days

The **early train** is the one to take. It is ~~31~~ *24 euros* and gets you there at \`11:58\`, see [the timetable](https://example.com/timetable?day=friday) or write to desk@example.com.[^1]

> [!TIP]
> Sit on the left side. The line follows the river for the last hour.

1. Pack on Thursday
   - Ticket and passport
   - Charger
2. Leave at 8:40

- [x] Train booked
- [ ] Hotel paid

| City | Nights | Price | Change |
| --- | --- | --- | --- |
| Lisbon | 2 | 240.00 € | +4% |
| Porto | 1 | 95.50 € | -12% |
| Coimbra | 1 | 80.00 € | 0% |
| Évora | 1 | 72.00 € | +1% |
| Faro | 2 | 164.00 € | -3% |

\`\`\`chart
{"title":"Spending by month","type":"bar","labels":["Aug","Sep","Oct","Nov","Dec"],"series":[{"name":"Travel","values":[320,410,180,260,540]},{"name":"Food","values":[410,390,430,402,470]}]}
\`\`\`

\`\`\`python
import csv
from pathlib import Path

RATE = 1.08  # euros to dollars


def total(path: Path, currency: str = "EUR") -> float:
    """Adds up one column of the table."""
    with path.open(encoding="utf-8") as file:
        amount = sum(float(row["price"]) for row in csv.DictReader(file))
    return amount * RATE if currency == "USD" else amount


print(f"All in all {total(Path('trip.csv')):.2f}")
\`\`\`

---

> [!WARNING]
> The hotel keeps the deposit if you cancel after Wednesday.

[^1]: The desk answers on weekdays.`;
const LONG_CODE = `Here is the change, and the whole file after it.

\`\`\`diff
--- a/trip.ts
+++ b/trip.ts
@@ -4,3 +4,3 @@
 const seats = await find(day);
-const best = seats[0];
+const best = seats.sort(byPrice)[0];
 return best;
\`\`\`

\`\`\`ts
${Array.from({ length: 40 }, (_, i) => `export const stop${i + 1} = { name: "Stop ${i + 1}", minutes: ${i * 7}, open: ${i % 3 > 0} }; // on the way`).join("\n")}
\`\`\`

A chart that cannot be drawn stays readable:

\`\`\`chart
{"type":"radar","labels":["a"]}
\`\`\`

![The river at sunset](https://photos.example.com/river.jpg?size=large)

| A | Longer table |
| --- | --- |
${Array.from({ length: 30 }, (_, i) => `| Row ${i + 1} | ${(i * 37) % 100} |`).join("\n")}`;
const OWN = `Two things for you:
- check https://example.com/a/very/long/address/that/goes/on/and/on?with=many&parts=in&it=yes.
- run \`pnpm test\` after that

\`\`\`js
const a = 5 * 3; // stars * stay
\`\`\`
trip.csv
\`\`\`
Train,Leaves,Price
IC 512,09:12,24
AP 121,10:12,31
\`\`\`
`;

const port = Number(process.argv[2] ?? 8799);
const token = "preview-key-that-opens-only-this-made-up-data";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let tried = false;
/** Meetings of the next days, as Google Calendar lists them. */
const madeUpCalendar = {
  list: async () => [],
  call: async () => ({
    text: JSON.stringify({
      events: ["Weekly planning", "Trip check-in", "Budget with Ana"].map((summary, index) => ({
        id: String(index),
        summary,
        start: { dateTime: new Date(Date.now() + (index + 1) * 20 * 3_600_000).toISOString() },
        conferenceUrl: `https://meet.google.com/abc-defg-hi${"jkl"[index]}`,
      })),
    }),
  }),
  close: async () => {},
};
/** Signs in by itself after a few seconds, and never opens Chrome. */
const account = {
  added: false,
  signingIn: false,
  signedIn: () => account.added,
  state: () => ({
    signingIn: account.signingIn,
    name: account.added ? "sam.assistant@example.com" : "",
    added: account.added,
  }),
  signIn: async () => {
    account.signingIn = true;
    setTimeout(() => {
      account.signingIn = false;
      account.added = true;
    }, 5000);
  },
  remove: async () => {
    account.added = false;
  },
};
const paint = fakeWindow(process.platform === "darwin" ? "/Applications/Paint.app" : undefined);
const world = start(
  async function* ({ prompt, system, tools }) {
    await wait(1500);
    if (system === RULE_SYSTEM) return yield '{"limit":"ask","over":5000}';
    // "Draw a box" asks for a window, and the bot's second line is where the owner takes over.
    if (/^draw/im.test(prompt.slice(-300))) {
      await tools?.call("screen_use_window", {
        ...{ program: "Paint", title: "Untitled - Paint" },
        reason: "Draw the box from your sketch around the title.",
      });
      return yield "I need to see the window for this.";
    }
    if (/sketch around the title/.test(prompt.slice(-2500))) {
      const at = (x: number) => ({ start_coordinate: [x, 100], coordinate: [x, 200] });
      paint.during = () => paint.touch();
      await tools?.call("screen_left_click_drag", { ...at(10), element: "the canvas" });
      return yield "The box is there.";
    }
    if (/fail/i.test(prompt.slice(-200))) throw new Error("scripted");
    const reply = /everything/i.test(prompt.slice(-200))
      ? RICH
      : "Here is the short version.\n\n1. **Trains** leave every hour.\n2. The *9:12* is the quiet one.\n\n| Train | Price |\n| --- | --- |\n| 9:12 | 24 |\n| 10:12 | 31 |\n\nShall I keep looking?";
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
  async (row) =>
    row.kind === "claude"
      ? madeUpCalendar
      : sourceOpener(world.vault, world.signIns, "", builtins)(row),
  undefined,
  undefined,
  {
    hands: paint.hands,
    askApps: async () => ({
      programs: ["Accounting", "Calculator", "Mail"].map((name) => ({ name, id: name })),
      windows: (process.platform === "darwin"
        ? ["/System/Applications/Notes.app", "/System/Applications/Calendar.app"]
        : [
            "C:\\Windows\\System32\\notepad.exe",
            "C:\\Windows\\explorer.exe",
            "C:\\Program Files\\A Company With A Long Name\\Its Product 2026\\Bin\\Accounting.exe",
          ]
      )
        .map((path, index) => ({ id: String(index), title: "A window", path }))
        .concat(paint.windows.filter(({ names }) => names)),
    }),
    hearing: { ready: () => true, transcribe: async () => "Which train should I take?" },
    account,
  },
);
const dist = process.argv.find((arg) => arg.startsWith("--dist="))?.slice("--dist=".length);
const isNew = process.argv.includes("--new");
if (!isNew) {
  Object.assign(world.services.ears, {
    state: () => ({ ready: true, loading: false, problem: "", done: 1, total: 1 }),
    transcribe: async () =>
      "Can you look up the first train on Friday, and tell Ana when I arrive?",
  });
}
const builtins = {
  schedules: scheduleTools(world.db, () => world.schedules),
  browser: new BrowserTools(join(import.meta.dirname, "../../../node_modules/.preview-browser")),
  code: new CodeRunner(),
  apps: world.services.apps,
  // The helper opens this one by itself.
  screen: world.services.apps,
};
const browserViews = new BrowserViews(builtins.browser);
const { services, api, db, vault, engine, engines } = world;
// The helper names its engine "fake"; the app expects a real name.
delete engines.fake;
const local = Object.assign(Object.create(engine), {
  models: async () => ["llama3.3:70b", "qwen3:14b"].map((id) => ({ id, label: id, accepts: [] })),
});
Object.assign(engines, createEngines(vault), { claude: engine, local });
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
      const added = { "Is this the right platform?": madeUpPhoto, "": madeUpPdf }[text];
      if (added && !botId && row) {
        const { name, type, data } = added();
        db.insert(messageFiles)
          .values({ messageId: row.id, position: 0, name, type, size: data.length, data })
          .run();
      }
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
            "document",
            "What to see",
            "# Lisbon\n\nThe tram and [the tile museum](https://example.com/museum?day=friday).",
          ],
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
  const formats = await api.threads.create({ title: "Formats", botIds: [otto] });
  await say(formats.id, [
    [null, "Plan my trip."],
    [otto, RICH],
    [null, OWN],
    [otto, LONG_CODE],
  ]);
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
    [null, "Is this the right platform?"],
    [mira, "Yes, that is platform 4. Your train leaves from the far end."],
    [null, ""],
    [mira, "That is your ticket for Friday, 9:12, coach 3, seat 42."],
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
  const tasks = db
    .insert(toolSources)
    .values({ name: "clickup", kind: "mcp", target: "https://mcp.clickup.com/mcp" })
    .returning()
    .get();
  const long =
    " Use the exact name of the list, or its id.\n\nThe result holds the name, the state, the people and the due date of each task. At most 100 tasks come back at once; ask for the next page to see more.";
  for (const [name, description, changes] of [
    ["clickup_search", "Search the whole workspace for tasks, docs and chats.", false],
    ["clickup_get_task", "Get one task with everything in it.", false],
    ["clickup_filter_tasks", "Call this tool to list tasks by state, person or date.", false],
    ["clickup_get_time_entries", "Get the time that was written down.", false],
    ["clickup_get_workspace_members", "Get the people of the workspace.", false],
    ["clickup_list_document_pages", "List the pages of a document.", false],
    ["clickup_get_chat_channels", "List the chat channels.", false],
    ["clickup_create_task", "Create a task in a list.", true],
    ["clickup_update_task", "Change a task.", true],
    ["clickup_delete_task", "Delete a task. This cannot be undone.", true],
    ["clickup_create_task_comment", "Write a comment on a task.", true],
    ["clickup_add_tag_to_task", "Add a tag to a task.", true],
    ["clickup_send_chat_message", "Send a message to a chat channel.", true],
  ] as const) {
    db.insert(tools)
      .values({
        sourceId: tasks.id,
        name,
        description: description + long,
        changes,
        rule: "ask",
        inputSchema: { type: "object" },
        fingerprint: name,
      })
      .run();
  }
  await api.tools.setBot({ id: tasks.id, botId: mira, on: true });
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
    createdAt: Date.now() - 3 * 3_600_000,
    seen: { conversation: "as it was" },
    expiresAt: Date.now() + 21 * 3_600_000,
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
          body: `Hi Ana,\n\nI arrive at 11:58 with the IC 512. See you at the station!${process.argv.includes("--long") ? "\n\nHere is a line that makes this email long.".repeat(12) : ""}`,
        },
      },
    ])
    .run();
  const older = await api.threads.create({ title: "Plan a trip to Rome", botIds: [mira] });
  await say(older.id, [
    [null, "Plan a trip to Rome for four of us."],
    [
      mira,
      "Two nights near Trastevere fit best. Prices are in [this overview](https://example.com/rome).",
    ],
    [null, "Can you put my mail in order every morning?"],
    [
      mira,
      "I need your mail for that.\n\n[Connect Composio](#connect-composio)\n\nThis is what I would do:\n\n- [x] Sort new mail\n- [ ] Draft answers\n- [ ] Tell you what is urgent",
    ],
  ]);
  const asked = db.select().from(messages).all().at(-1);
  db.insert(approvals)
    .values({
      ...{ ...ask, threadId: older.id, messageId: asked?.id ?? 0, source: "schedules" },
      ...{ tool: "add", fingerprint: "add" },
      input: {
        title: "Morning mail",
        task: "Sort new mail and tell me what is urgent.",
        rule: { repeat: "weekly", days: [1, 2, 3, 4, 5], time: "08:00" },
      },
    })
    .run();
  const spoken = await api.threads.create({ title: "Quick call about Friday", botIds: [mira] });
  await say(spoken.id, [
    [null, "Which train should I take?"],
    [mira, "The one at 9:12. It is cheaper and quieter."],
    [null, "Good, and is there coffee on board?"],
    [mira, "Yes, in coach 5."],
  ]);
  db.update(messages).set({ via: "call" }).where(eq(messages.threadId, spoken.id)).run();
  await say(spoken.id, [
    [null, "Thanks for the call!"],
    [mira, "Any time."],
  ]);
  const calendar = db
    .insert(toolSources)
    .values({ name: "calendar", kind: "claude", target: "calendar" })
    .returning()
    .get();
  db.insert(tools)
    .values({
      ...{ sourceId: calendar.id, name: "list_events", description: "Lists events." },
      ...{ changes: false, inputSchema: { type: "object" }, fingerprint: "list_events" },
    })
    .run();
  await api.tools.setBot({ id: calendar.id, botId: mira, on: true });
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
  await api.triggers.add({
    ...{ kind: "webhook", title: "Broken builds", botId: otto, only: "failed" },
    task: "Say in two lines what broke.",
    steps: [{ botId: june, task: "Suggest a fix, and who should look at it." }],
  });
  const issues = await api.triggers.add({
    ...{ kind: "github", title: "Sort new issues", botId: mira, query: "repo:acme/shop is:issue" },
    task: "Say how urgent each one is.",
  });
  await api.triggers.setOn({ id: issues.id, on: false });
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
  const screen = services.toolbox.sources().find(({ target }) => target === "screen");
  const text = "Never write to my landlord, rent@example.com";
  const landlord = {
    limit: "never" as const,
    does: ["send" as const],
    words: ["rent@example.com"],
  };
  await api.rules.add({ botId: null, text, rule: landlord });
  if (screen) await api.tools.setBot({ id: screen.id, botId: otto, on: true });
  const { id: noon } = await api.memories.add({
    botId: mira,
    text: "Prefers to arrive before noon.",
  });
  await api.memories.add({ botId: mira, text: "Travels with hand luggage only." });
  // What bots noted while they wrote: one line, and in the group enough of them to fold.
  const note = (author: string, noted: { id: string | null; text: string }[]) => {
    const first = db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.botId, author), eq(messages.status, "done")))
      .orderBy(asc(messages.createdAt))
      .get();
    if (first) db.update(messages).set({ memories: noted }).where(eq(messages.id, first.id)).run();
  };
  note(mira, [
    { id: noon, text: "Prefers to arrive before noon." },
    { id: "deleted-since", text: "Likes window seats." },
  ]);
  const facts = ["The trip may cost 600 euros.", "Pays by card.", "Counts food separately."];
  const kept: { id: string | null; text: string }[] = [];
  for (const text of facts) {
    kept.push({ id: (await api.memories.add({ botId: otto, text })).id, text });
  }
  const latest = db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.botId, mira), eq(messages.status, "done")))
    .orderBy(desc(messages.id))
    .get();
  if (latest) {
    const description = "When I want to compare trains and flights for a trip.";
    const body =
      "1. Ask for the day and the latest arrival.\n2. Compare the total time, door to door.\n3. Name the cheapest and the fastest.";
    const draft = { botId: mira, messageId: latest.id, name: "Compare trips", description, body };
    db.insert(skillDrafts).values(draft).run();
  }
  note(otto, [...kept, { id: null, text: "Wants a receipt for everything." }]);
  await api.skills.save({
    name: "Weekly report",
    description: "When asked for a summary of the week",
    body: "Three points, most important first.",
  });
  if (process.argv.includes("--long")) {
    const max = await bot(
      "Maximiliane von Habsburg-Lothringen Jr.",
      "owl:#1faa6b",
      "You answer in full detail. ".repeat(12),
    );
    const code = [
      "Here is every kind of text at once.",
      "# Heading one\n\n## Heading two\n\n### Heading three",
      "A paragraph with `inline code`, a ~~crossed out~~ word, **bold** and *italic*, long enough to wrap over more than one line in a bubble.",
      "> A quote that somebody said a long time ago, and that is long enough to wrap.",
      "```ts\nexport async function find(query: string, limit = 20): Promise<readonly Train[]> { return await db.select().from(trains).where(like(trains.name, query)).limit(limit); }\n\nconst short = 1;\n```",
      "1. First\n   - Nested one\n   - Nested two\n2. Second\n\n- [x] Done\n- [ ] Not done",
      "| Train | Leaves | Arrives | Platform | Operator | Seats | Price |\n| --- | --- | --- | --- | --- | --- | ---: |\n| IC 512 | 09:12 | 11:58 | 4 | Comboios de Portugal | 120 | 24.00 |\n| AP 121 | 10:12 | 12:40 | 11 | Comboios de Portugal | 8 | 31.50 |",
      "---",
      "https://example.com/a/very/long/address/without/any/spaces/that/has/to/break/somewhere/or/it/pushes/the/bubble/out?query=1234567890",
    ].join("\n\n");
    const long = await api.threads.create({ title: "Maximiliane", botIds: [max] });
    const rows: [string | null, string, string?][] = [];
    for (let turn = 0; turn < 30; turn += 1) {
      rows.push([null, `Question ${turn + 1}`], [max, `Answer ${turn + 1}.`]);
    }
    await say(long.id, [
      ...rows,
      [null, "Ok"],
      [max, code],
      [null, `${"A long question that wraps over a few lines. ".repeat(6)}\n\n${"x".repeat(140)}`],
      [max, "This one stopped halfway", "stopped"],
      [null, "And again?"],
      [max, "", "failed"],
    ]);
    const crowd = await api.threads.create({
      title: "The whole family plans the summer holiday",
      botIds: [max, mira, otto, june],
    });
    await say(crowd.id, [
      [null, "@Mira what do you think?"],
      [max, "I would go by train."],
      [max, "Two messages in a row from the same bot."],
      [mira, "The night train is cheaper."],
      [otto, code],
    ]);
  }
}

/** Some finished work in the first chat, as a bot leaves it behind. */
const [worker] = isNew ? [] : await api.bots.list();
const place = (await api.threads.list()).find(
  ({ kind, botIds }) => kind === "direct" && botIds[0] === worker?.id,
);
if (worker && place) {
  const did = (source: string, tool: string, input: Record<string, unknown>) =>
    services.toolbox.work.start(place.id, {
      messageId: 0,
      botId: worker.id,
      bot: worker.name,
      source,
      tool,
      input,
    });
  did("browser", "search", { query: "Night trains from Berlin to Vienna" })(
    "done",
    "Four results.",
  );
  did("code", "run", { language: "python", code: "print(sum([89, 24, 12]))" })("done", "125");
}

const hosts = [`127.0.0.1:${port}`];
const app = createApp({
  services: {
    ...services,
    browser: builtins.browser,
    browserViews,
    origins: [`http://127.0.0.1:${port}`],
  },
  token,
  hosts,
  origins: hosts.map((host) => `http://${host}`),
  webDir: dist ?? join(import.meta.dirname, "../../web/dist"),
  report: (line) => console.error(line),
});
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () =>
  console.log(`http://127.0.0.1:${port} key: ${token}`),
);
server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) =>
  browserViews.upgrade(request, socket, head, {
    hosts,
    origins: hosts.map((host) => `http://${host}`),
  }),
);

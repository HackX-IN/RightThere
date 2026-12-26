import { expect, it } from "vitest";
import { botToolSources, toolSources, tools } from "../../server/src/schema.ts";
import { composer, log, openApp, openSettings, type Served, say } from "./world.ts";

/** Stands in for the owner's Claude account, where Gmail and the calendar are connected. */
function connectAtOnce({ db, toolSettings }: Served, botId: string) {
  toolSettings.connect = async (app) => {
    const source = { name: app, kind: "claude" as const, target: app };
    const { id } = db.insert(toolSources).values(source).returning().get();
    db.insert(botToolSources).values({ botId, sourceId: id }).run();
    const offered = { calendar: "list_events" }[app] ?? "search_threads";
    db.insert(tools)
      .values({
        ...{ sourceId: id, name: offered, description: "Looks.", inputSchema: {} },
        ...{ changes: false, rule: "ask", fingerprint: "x" },
      } as typeof tools.$inferInsert)
      .run();
    return { state: "connected", id };
  };
}

it("several chats with one bot stand under it, named by what they are about", async () => {
  const { page, api, ids } = await openApp({ bots: ["Kit", "Mira"] });
  const botId = ids.Kit?.botId ?? "";
  const { id } = await api.threads.create({ title: "New chat", botIds: [botId] });
  await api.messages.send({ threadId: id, text: "Hi Kit! Plan a trip to Rome. We are four." });
  const chats = page.getByRole("button", { name: "Chats with Kit" });
  await chats.waitFor();
  expect(await page.getByRole("button", { name: "Chats with Mira" }).count()).toBe(0);
  if ((await chats.getAttribute("aria-expanded")) === "false") await chats.click();
  await page
    .getByRole("button", { name: /Plan a trip to Rome/ })
    .first()
    .click();
  await log(page).getByText("We are four.").waitFor();
  await chats.click();
  expect(await chats.getAttribute("aria-expanded")).toBe("false");
  // An empty chat is used again, not left behind.
  await page.keyboard.press("Control+Shift+O");
  await page.getByRole("heading", { name: /What do you need/ }).waitFor();
  await page.keyboard.press("Control+Shift+O");
  await page.waitForTimeout(300);
  expect((await api.threads.list()).filter(({ botIds }) => botIds[0] === botId)).toHaveLength(3);
});

it("the owner connects an app from the chat with one click", async () => {
  const world = await openApp({
    reply: async function* () {
      yield "I need your mail for that.\n\n[Connect Gmail](#connect-gmail)\n\n[Connect Evil](#connect-evil)";
    },
  });
  const { page, ids } = world;
  connectAtOnce(world, ids.Kit?.botId ?? "");
  await say(page, "Sum up my mail");
  await log(page).getByRole("button", { name: "Connect Gmail" }).click();
  await log(page).getByText("Signed in. Your bots can try it now.").waitFor();
  expect(await log(page).getByRole("button", { name: "Connect Evil" }).count()).toBe(0);
});

it("a meeting comes from the calendar with one switch", async () => {
  const hearing = { ready: () => true, transcribe: async () => "" };
  const startsAt = Date.now() + 3 * 3_600_000;
  const events = [
    {
      id: "1",
      summary: "Weekly planning",
      start: { dateTime: new Date(startsAt).toISOString() },
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
    },
  ];
  const world = await openApp({
    // A switch is offered only once the bot has an account to join Meet with.
    parts: {
      hearing,
      accounts: {
        meet: { state: () => ({ signedIn: true, signingIn: false }) },
        clickup: { state: () => ({ signedIn: false, signingIn: false }) },
      },
    },
    source: {
      list: async () => [],
      call: async () => ({ text: JSON.stringify({ events }) }),
      close: async () => {},
    },
  });
  const { page, api, ids, ears } = world;
  Object.assign(ears, {
    state: () => ({ ready: true, loading: false, problem: "", done: 1, total: 1 }),
  });
  connectAtOnce(world, ids.Kit?.botId ?? "");
  await page.reload();
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: "Connect", exact: true }).click();
  const send = settings.getByRole("switch", { name: "Weekly planning" });
  await send.click();
  await expect.poll(() => api.meetings.list()).toMatchObject([{ status: "planned", startsAt }]);
  await expect.poll(() => send.isChecked()).toBe(true);
  await send.click();
  await expect.poll(() => api.meetings.list()).toEqual([]);
});

it("the panel shows the context, the pages a reply came from, and schedules with a switch", async () => {
  const { page, api, ids } = await openApp({
    reply: async function* () {
      yield "It is in [the timetable](https://example.com/times).";
    },
  });
  const botId = ids.Kit?.botId ?? "";
  await api.schedules.add({
    botId,
    title: "Morning mail",
    task: "Sum it up",
    rule: { repeat: "weekly", days: [1, 2, 3, 4, 5], time: "08:00" },
    zone: "Europe/Berlin",
  });
  await say(page, "When does it leave?");
  await log(page).getByText("the timetable").waitFor();
  await page.getByRole("button", { name: "Bot details" }).click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await panel.getByRole("region", { name: "Sources" }).getByText("example.com").waitFor();
  await panel.getByRole("region", { name: "Context" }).getByText("2 messages").waitFor();
  await panel.getByRole("switch", { name: "Morning mail is on" }).click();
  await expect.poll(async () => (await api.schedules.list())[0]?.nextAt).toBeNull();
});

it("a new message brings the owner to the end, wherever they were reading", async () => {
  const { page } = await openApp({
    height: 500,
    reply: async function* ({ prompt }) {
      yield prompt.includes("second") ? "The last word." : "A long line.\n\n".repeat(60);
    },
  });
  await say(page, "first");
  await expect.poll(() => page.getByRole("button", { name: "Stop", exact: true }).count()).toBe(0);
  await log(page).evaluate((node) => {
    let box: Element | null = node;
    while (box && box.scrollHeight <= box.clientHeight + 5) box = box.parentElement;
    box?.scrollTo(0, 0);
  });
  await composer(page).fill("second");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const box = await log(page).getByText("The last word.").boundingBox();
      return box !== null && box.y > 0 && box.y < 500;
    })
    .toBe(true);
});

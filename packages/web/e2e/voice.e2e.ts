import { expect, it } from "vitest";
import { log, openApp, openSettings } from "./world.ts";

/** Stands in for the speech model, which is a large download. */
const hearing = { ready: () => true, transcribe: async () => "Which train should I take?" };
const ready = { ready: true, loading: false, problem: "", done: 1, total: 1 };

/** Calls are an early version, so the owner turns them on first. */
async function callsOn(page: Parameters<typeof log>[0]) {
  const settings = await openSettings(page, "Voice");
  await settings.getByRole("switch", { name: "Voice calls" }).click();
  await page.keyboard.press("Escape");
}

const withEars = async () => {
  const app = await openApp({ parts: { hearing } });
  Object.assign(app.ears, { state: () => ready });
  await app.page.reload();
  return app;
};

it("a call hears the owner, answers, and ends in the chat", async () => {
  const { page, api, ids } = await withEars();
  await callsOn(page);
  await page.getByRole("button", { name: "Call Kit" }).click();
  const call = page.getByRole("dialog", { name: "Call with Kit" });
  const words = call.getByRole("log", { name: "Transcript" });
  if (!(await words.isVisible())) await call.getByRole("button", { name: "Transcript" }).click();
  await words.getByText("Which train should I take?").first().waitFor({ timeout: 15_000 });
  await words.getByText("Hello from the bot.").first().waitFor({ timeout: 15_000 });
  await call.getByRole("button", { name: "Hang up" }).click();
  await expect.poll(() => page.getByRole("button", { name: "Hang up" }).count()).toBe(0);
  const { messages } = await api.messages.list({ threadId: ids.Kit?.threadId ?? "" });
  expect(messages[0]).toMatchObject({ author: "owner", text: "Which train should I take?" });

  // One block, however much was said. What was said is inside.
  const block = log(page).getByRole("region", { name: "Voice call" });
  await block.waitFor();
  expect(await block.count()).toBe(1);
  expect(await log(page).getByText("Hello from the bot.").count()).toBe(0);
  await block.getByRole("button", { name: /Voice call/ }).click();
  await block.getByText("Hello from the bot.").first().waitFor();
});

it("a call without the speech model leads to the page that sets it up", async () => {
  const { page } = await openApp();
  expect(await page.getByRole("button", { name: "Call Kit" }).count()).toBe(0);
  await callsOn(page);
  await page.getByRole("button", { name: "Call Kit" }).click();
  await page.getByRole("dialog", { name: "Voice" }).getByText("Speech model").waitFor();
});

it("a voice message is written down, stays playable, and can be thrown away", async () => {
  const { page, api, ids, ears } = await withEars();
  Object.assign(ears, { transcribe: async () => "Which train should I take?" });
  await page.getByRole("button", { name: "Record a voice message" }).click();
  await page.getByRole("button", { name: "Discard recording" }).click();
  await page.getByRole("button", { name: "Record a voice message" }).click();
  const send = page.getByRole("button", { name: "Send voice message" });
  await expect.poll(() => send.isEnabled(), { timeout: 8000 }).toBe(true);
  await send.click();
  await log(page).getByText("Which train should I take?").waitFor();
  await log(page).getByText("Hello from the bot.").waitFor();
  await log(page).getByRole("button", { name: "Play voice message" }).click();
  await log(page).getByRole("button", { name: "Pause" }).waitFor();
  const { messages } = await api.messages.list({ threadId: ids.Kit?.threadId ?? "" });
  expect(messages).toHaveLength(2);
  expect(messages[0]?.files).toMatchObject([{ type: "audio/wav" }]);
});

it("a voice message without the speech model offers to get it", async () => {
  const { page } = await openApp();
  await page.getByRole("button", { name: "Record a voice message" }).click();
  const bar = page.getByRole("region", { name: "Voice message" });
  await bar.getByRole("button", { name: "Download" }).waitFor();
  await bar.getByRole("button", { name: "Close" }).click();
  await page.getByRole("combobox", { name: "Message Kit" }).waitFor();
});

it("a meeting is planned for tomorrow and can be cancelled", async () => {
  const { page, api } = await withEars();
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: "Send a bot" }).click();
  await settings.getByRole("textbox", { name: "Meeting link" }).fill("https://example.com/room");
  await settings.getByRole("textbox", { name: "Name" }).fill("Weekly planning");
  await settings.getByRole("radio", { name: "Later" }).check();
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");
  await settings.locator('input[type="date"]').fill(tomorrow);
  await settings.getByLabel("Time", { exact: true }).fill("10:30");
  const save = settings.locator('button[type="submit"]');
  await save.click();
  await settings.getByText("This is not a Google Meet or Teams link.").waitFor();
  expect(await api.meetings.list()).toEqual([]);
  await settings
    .getByRole("textbox", { name: "Meeting link" })
    .fill("https://meet.google.com/abc-defg-hij");
  await save.click();
  await settings.getByRole("button", { name: /Weekly planning/ }).waitFor();
  const [planned] = await api.meetings.list();
  expect(planned).toMatchObject({
    status: "planned",
    startsAt: new Date(`${tomorrow}T10:30`).getTime(),
  });
  await settings.getByRole("button", { name: /Weekly planning/ }).click();
  await settings.getByRole("button", { name: "Cancel this meeting" }).click();
  await settings.getByRole("heading", { name: "No meetings yet" }).waitFor();
  expect(await api.meetings.list()).toEqual([]);
});

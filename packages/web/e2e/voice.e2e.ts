import { expect, it } from "vitest";
import { log, openApp, openSettings } from "./world.ts";

/** Stands in for the speech model, which is a large download. */
const hearing = { ready: () => true, transcribe: async () => "Which train should I take?" };
const ready = { ready: true, loading: false, problem: "", done: 1, total: 1 };

const withEars = async () => {
  const app = await openApp({ parts: { hearing } });
  Object.assign(app.ears, { state: () => ready });
  await app.page.reload();
  return app;
};

it("a planned meeting is listed and can be cancelled", async () => {
  const { page, api, ids } = await withEars();
  const startsAt = Date.now() + 86_400_000;
  await api.meetings.add({
    botId: ids.Kit?.botId ?? "",
    title: "Weekly planning",
    url: "https://meet.google.com/abc-defg-hij",
    startsAt,
    speaks: false,
  });
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: /Weekly planning/ }).click();
  await settings.getByRole("button", { name: "Cancel this meeting" }).click();
  await settings.getByRole("heading", { name: "No meetings yet" }).waitFor();
  expect(await api.meetings.list()).toEqual([]);
});

/** A tone that lasts long enough to be interrupted. */
const longSound = {
  pcm: Buffer.from(
    Int16Array.from({ length: 16_000 * 20 }, (_, at) => Math.sin(at / 8) * 3_000).buffer,
  ),
  rate: 16_000,
};

/** An app where the owner chose keys to talk with. The made-up microphone hears `words`, in turn. */
async function withTalk(words: string[]) {
  const app = await openApp({
    reply: async function* () {
      yield "You have two meetings. The first is at three.\n\nThe whole list.";
    },
  });
  const { page, ears, mouth } = app;
  Object.assign(ears, { state: () => ready, ready: () => true });
  Object.assign(ears, { transcribe: async () => words.shift() ?? "" });
  Object.assign(mouth, { ready: () => true, keepsUp: () => true, speak: async () => longSound });
  // When the microphone's sound first gets loud, and when the speech falls silent.
  await page.addInitScript(() => {
    const times: Record<string, number> = {};
    Object.assign(window, { times });
    const { pause } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.pause = function () {
      if (!this.paused) times.silent = performance.now();
      return pause.call(this);
    };
    addEventListener("keydown", () => (times.key = performance.now()), true);
    const native = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends native {
      constructor(...given: ConstructorParameters<typeof native>) {
        super(...given);
        times.loud = 0;
        this.port.addEventListener("message", ({ data }: MessageEvent<Float32Array>) => {
          const loud = Math.hypot(...data) / Math.sqrt(data.length);
          // The frame that has just ended began a tenth of a second ago.
          if (!times.loud && loud > 0.02) times.loud = performance.now() - 100;
        });
      }
    };
  });
  await page.reload();
  const settings = await openSettings(page, "Voice");
  await settings.getByRole("button", { name: "Choose keys" }).click();
  await page.keyboard.press("Control+Shift+Space");
  await settings.getByRole("button", { name: "Ctrl + Shift + Space" }).waitFor();
  await page.keyboard.press("Escape");
  const panel = page.getByRole("region", { name: "Talk" });
  const talk = async (forMs = 900) => {
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.down("Space");
    await panel.getByText("Listening.").waitFor();
    await page.waitForTimeout(forMs);
    await page.keyboard.up("Space");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
  };
  const times = () =>
    page.evaluate(() => (window as unknown as { times: Record<string, number> }).times);
  return { ...app, panel, talk, times };
}

it("holding the keys asks a question aloud, and Esc keeps it from being sent", async () => {
  const { page, panel, talk, api, ids } = await withTalk(["Never mind this one", "What is next?"]);
  const threadId = ids.Kit?.threadId ?? "";
  await talk();
  await panel.getByText("Never mind this one").waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => panel.count()).toBe(0);
  await page.waitForTimeout(3_000);
  expect((await api.messages.list({ threadId })).messages).toEqual([]);

  await talk();
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await log(page).getByText("What is next?").waitFor();
  await panel.getByText("You have two meetings.").waitFor();
  await log(page).getByText("The whole list.").waitFor();
  await panel.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => panel.count()).toBe(0);
});

it("speaking over an answer silences it, and so do the keys", async () => {
  // The sound file of the made-up microphone speaks for 1.2 seconds in every 4.2.
  const { page, panel, talk, times } = await withTalk(["What is next?", "Wait.", "And tomorrow?"]);
  await talk();
  await panel.getByText("You have two meetings.").waitFor();
  await panel.getByText("The rest is in the chat.").waitFor();
  const spoken = await times();
  const byVoice = (spoken.silent ?? 0) - (spoken.loud ?? 0);
  console.info(`Silent ${Math.round(byVoice)} ms after the voice began.`);
  expect(byVoice).toBeGreaterThan(0);
  expect(byVoice).toBeLessThan(1_000);
  await page.evaluate(() => localStorage.setItem("talk-over", "off"));
  await talk();
  await panel.getByText("You have two meetings.").waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await page.keyboard.down("Space");
  await panel.getByText("Listening.").waitFor();
  const pressed = await times();
  const byKeys = (pressed.silent ?? 0) - (pressed.key ?? 0);
  console.info(`Silent ${byKeys.toFixed(1)} ms after the keys went down.`);
  expect(byKeys).toBeLessThan(200);
  for (const key of ["Space", "Shift", "Control"]) await page.keyboard.up(key);
});

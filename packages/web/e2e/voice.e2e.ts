import { expect, it } from "vitest";
import { log, mailbox, type Options, openApp, openSettings, untilAborted } from "./world.ts";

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
async function withTalk(words: string[], options: Options = {}, handsFree = false) {
  const app = await openApp({
    reply: async function* () {
      yield "You have two meetings. The first is at three.\n\nThe whole list.";
    },
    ...options,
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
  if (!handsFree) {
    await page.evaluate(() => {
      localStorage.setItem("talk-hands-free", "off");
      localStorage.setItem("talk-over", "on");
    });
  }
  await page.reload();
  const settings = await openSettings(page, "Voice");
  await settings.getByRole("button", { name: "Choose keys" }).click();
  await page.keyboard.press("Control+Shift+Space");
  // A Mac names the keys by their signs. The browser runs on the same system as the test.
  const shown = process.platform === "darwin" ? "⌃ ⇧ Space" : "Ctrl + Shift + Space";
  await settings.getByRole("button", { name: shown }).waitFor();
  await page.keyboard.press("Escape");
  const panel = page.getByRole("region", { name: "Talk" });
  const talk = async (forMs = 900) => {
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.down("Space");
    await panel.getByText("Listening").waitFor();
    await page.waitForTimeout(forMs);
    await page.keyboard.up("Space");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
  };
  const times = () =>
    page.evaluate(() => (window as unknown as { times: Record<string, number> }).times);
  return { ...app, panel, talk, times };
}

it("holding the keys asks a question aloud, and Esc takes it back", async () => {
  let calls = 0;
  const { page, panel, talk, api, ids } = await withTalk(["Never mind this one", "What is next?"], {
    reply: async function* (_, signal) {
      if (calls++ === 0) await untilAborted(signal);
      yield "You have two meetings. The first is at three.\n\nThe whole list.";
    },
  });
  const threadId = ids.Kit?.threadId ?? "";
  await talk();
  await panel.getByText("Never mind this one").waitFor();
  const statuses = async () =>
    (await api.messages.list({ threadId })).messages.map(({ author, status }) => [author, status]);
  // Taken back any sooner, the words would never have left the page, and there would be no reply.
  await expect.poll(async () => (await statuses()).length).toBe(2);
  await page.keyboard.press("Escape");
  await expect.poll(() => panel.count()).toBe(0);
  await expect.poll(statuses).toEqual([
    ["owner", "done"],
    ["bot", "stopped"],
  ]);

  await talk();
  await log(page).getByText("What is next?").waitFor();
  await panel.getByText("You have two meetings.").waitFor();
  await log(page).getByText("The whole list.").waitFor();
  await panel.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => panel.count()).toBe(0);
});

it("one press starts a conversation that goes on until the next", async () => {
  const beep = { pcm: Buffer.from(longSound.pcm.subarray(0, 16_000)), rate: 16_000 };
  const { page, panel, mouth } = await withTalk(
    ["What is next?", "And tomorrow?"],
    {
      reply: async function* ({ prompt }) {
        yield prompt.includes("And tomorrow?") ? "Tomorrow is free." : "You have two meetings.";
      },
    },
    true,
  );
  Object.assign(mouth, { speak: async () => beep });
  await page.keyboard.press("Control+Shift+Space");
  // The made-up microphone speaks for a moment every 4.2 seconds, and nobody holds a key.
  await log(page).getByText("You have two meetings.").waitFor();
  await log(page).getByText("Tomorrow is free.").waitFor();
  await panel.getByText("Listening").waitFor();
  await page.keyboard.press("Control+Shift+Space");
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
  await panel.getByText("Listening").waitFor();
  const pressed = await times();
  const byKeys = (pressed.silent ?? 0) - (pressed.key ?? 0);
  console.info(`Silent ${byKeys.toFixed(1)} ms after the keys went down.`);
  expect(byKeys).toBeLessThan(200);
  for (const key of ["Space", "Shift", "Control"]) await page.keyboard.up(key);
});

it("an email read aloud goes out after a spoken yes, and only that one", async () => {
  const source = mailbox();
  const app = await withTalk(["Write to Ana", "Yes", "Send it", "Send it"], {
    source,
    reply: async function* ({ tools, prompt }) {
      if (prompt.includes("Sent.")) return yield "Ana knows.";
      await tools?.call("mail_send_email", { to: "ana@example.com" });
      yield "It is ready.";
    },
  });
  const { page, panel, talk, api, ids, mouth } = app;
  const beep = { pcm: Buffer.from(longSound.pcm.subarray(0, 16_000)), rate: 16_000 };
  const spoken: string[] = [];
  Object.assign(mouth, {
    speak: async (_voice: string, text: string) => {
      spoken.push(text);
      return beep;
    },
  });
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  const settings = await openSettings(page, "Voice");
  await settings.getByRole("combobox", { name: "Approve by voice" }).click();
  await page.getByRole("option", { name: "Also sending" }).click();
  await settings.getByText("A bot reads out the whole message").waitFor();
  // The made-up microphone would speak over the first sentence.
  await settings.getByRole("switch", { name: "Speak over an answer" }).click();
  await page.keyboard.press("Escape");

  await talk();
  const ready = panel.getByText(/Hold .* and say “send it”/);
  await ready.waitFor();
  expect(spoken.join(" ")).toContain("Send email in mail. to: ana@example.com.");
  await page.waitForTimeout(500);
  // A bare yes is not enough for a message: it is read again.
  await talk();
  await panel.getByText("Listen to all of it first.").waitFor();
  await ready.waitFor();
  expect(source.sent).toEqual([]);
  await page.waitForTimeout(500);
  await talk();
  await panel.getByText("You approved this by voice").waitFor();
  expect(source.sent).toEqual([]);
  await log(page).getByText("Ana knows.").waitFor();
  expect(source.sent).toEqual([{ to: "ana@example.com" }]);
  const again = await openSettings(page, "Activity");
  await again.getByText("You approved by voice (medium risk)").waitFor();
});

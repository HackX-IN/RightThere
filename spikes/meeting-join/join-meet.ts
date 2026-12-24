// Joins a real Google Meet that the owner hosts, plays beeps and reports how loud others are.
// It stores no audio. It uses a new, signed-out Chrome and does not hide that it is automated: if
// Google refuses it, that is the result.
import { chromium } from "playwright-core";
import { BOT_BROWSER_ARGS, installBotAudio, speak } from "./bot-audio.ts";
import { loudness, tone } from "./tone.ts";

const NAME = "RightThere test bot (AI)";
const ADMIT_MS = 120_000;
const LISTEN_MS = 30_000;
const RATE = 48_000;

const url = process.env.MEET_URL ?? "";
if (!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(url)) {
  console.error("Fill in MEET_URL in .env, for example https://meet.google.com/abc-defg-hij.");
  process.exit(1);
}

const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: BOT_BROWSER_ARGS,
});
try {
  const context = await browser.newContext({ locale: "en-US" });
  await context.grantPermissions(["microphone", "camera"], { origin: "https://meet.google.com" });
  let loudest = 0;
  let blocks = 0;
  await installBotAudio(context, ({ samples }) => {
    blocks++;
    loudest = Math.max(loudest, loudness(samples));
  });

  const page = await context.newPage();
  await page.goto(url, { timeout: 30_000 });
  await page.getByRole("textbox", { name: /your name/i }).fill(NAME, { timeout: 30_000 });
  await page.getByRole("button", { name: /ask to join|join now/i }).click();
  console.log("Asked to join. Admit the bot in your meeting within 2 minutes.");
  await page.getByRole("button", { name: /leave call/i }).waitFor({ timeout: ADMIT_MS });
  // The waiting room may show the same button, so call audio is the proof of being admitted.
  const admitBy = Date.now() + ADMIT_MS;
  while (blocks === 0) {
    if (Date.now() > admitBy) throw new Error("No call audio arrived. Was the bot admitted?");
    await page.waitForTimeout(500);
  }

  console.log("Joined. You should hear three beeps. Then say something for 30 seconds.");
  for (let i = 0; i < 3; i++) {
    await speak(page, tone(440, 0.5, RATE), RATE);
    await speak(page, new Float32Array(RATE / 2), RATE);
  }
  await page.waitForTimeout(LISTEN_MS);
  console.log(`Heard ${blocks} audio blocks, loudest ${loudest.toFixed(4)} (0 is silence).`);
  await page.getByRole("button", { name: /leave call/i }).click();
} catch (error) {
  console.error("Did not finish:", error instanceof Error ? error.message.split("\n")[0] : error);
  process.exitCode = 1;
} finally {
  await browser.close();
}

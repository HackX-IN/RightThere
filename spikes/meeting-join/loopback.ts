// Proves, without a real meeting, that a bot can be heard and can hear others in a browser call.
// Two separate browser sessions call each other over WebRTC. Nothing leaves this PC.
import { type BrowserContext, chromium, type Page } from "playwright-core";
import { BOT_BROWSER_ARGS, type HeardAudio, installBotAudio, speak } from "./bot-audio.ts";
import { tone, toneShare } from "./tone.ts";

const ORIGIN = "https://meeting.test";
const BOT_TONE = 440;
const GUEST_TONE = 1000;
const RATE = 48_000;

const browser = await chromium.launch({
  channel: "chrome",
  headless: !process.argv.includes("--show"),
  args: BOT_BROWSER_ARGS,
});
const deadline = setTimeout(() => {
  console.error("Timed out after 45 s.");
  process.exit(1);
}, 45_000);

try {
  const bot = await joinCall("bot");
  const guest = await joinCall("guest");

  const offer = await bot.page.evaluate(() => call.offer());
  const answer = await guest.page.evaluate((sdp) => call.answer(sdp), offer);
  await bot.page.evaluate((sdp) => call.accept(sdp), answer);
  await Promise.all([bot, guest].map(({ page }) => page.evaluate(() => call.connected())));

  await Promise.all([
    speak(bot.page, tone(BOT_TONE, 4, RATE), RATE),
    speak(guest.page, tone(GUEST_TONE, 4, RATE), RATE),
  ]);
  await bot.page.waitForTimeout(4_500);

  const heardByGuest = bestShare(guest.heard, BOT_TONE);
  const heardByBot = bestShare(bot.heard, GUEST_TONE);
  const echo = bestShare(bot.heard, BOT_TONE);
  console.log(`guest hears the bot:  ${heardByGuest.toFixed(2)}`);
  console.log(`bot hears the guest:  ${heardByBot.toFixed(2)}`);
  console.log(`bot hears itself:     ${echo.toFixed(2)}`);
  const passed = heardByGuest > 0.8 && heardByBot > 0.8 && echo < 0.1;
  console.log(passed ? "PASS" : "FAIL");
  process.exitCode = passed ? 0 : 1;
} finally {
  clearTimeout(deadline);
  await browser.close();
}

async function joinCall(name: string): Promise<{ page: Page; heard: HeardAudio[] }> {
  const context: BrowserContext = await browser.newContext();
  const heard: HeardAudio[] = [];
  await context.grantPermissions(["microphone"], { origin: ORIGIN });
  await installBotAudio(context, (audio) => heard.push(audio));
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`${name}: ${error.message}`));
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      headers: {
        // Like real meeting sites: no scripts from blobs, no inline scripts without the nonce.
        "content-security-policy":
          "script-src 'nonce-page'; object-src 'none'; require-trusted-types-for 'script'",
      },
      body: `<!doctype html><script nonce="page">(${callPage})()</script>`,
    }),
  );
  await page.goto(`${ORIGIN}/`);
  return { page, heard };
}

function bestShare(heard: HeardAudio[], frequency: number): number {
  return Math.max(
    0,
    ...heard.map(({ samples, sampleRate }) => toneShare(samples, frequency, sampleRate)),
  );
}

declare const call: {
  offer(): Promise<string>;
  answer(offer: string): Promise<string>;
  accept(answer: string): Promise<void>;
  connected(): Promise<void>;
};

/** A tiny meeting site. It knows nothing about the bot and uses only standard browser features. */
function callPage(): void {
  const peer = new RTCPeerConnection();
  const ready = navigator.mediaDevices.getUserMedia({ audio: true, video: true }).then((stream) => {
    for (const track of stream.getTracks()) peer.addTrack(track, stream);
  });
  const describe = async (description: RTCSessionDescriptionInit) => {
    await peer.setLocalDescription(description);
    if (peer.iceGatheringState !== "complete") {
      await new Promise<void>((resolve) => {
        peer.addEventListener("icegatheringstatechange", () => {
          if (peer.iceGatheringState === "complete") resolve();
        });
      });
    }
    return peer.localDescription?.sdp ?? "";
  };
  Object.assign(window, {
    call: {
      async offer() {
        await ready;
        return describe(await peer.createOffer());
      },
      async answer(sdp: string) {
        await ready;
        await peer.setRemoteDescription({ type: "offer", sdp });
        return describe(await peer.createAnswer());
      },
      accept: (sdp: string) => peer.setRemoteDescription({ type: "answer", sdp }),
      async connected() {
        while (peer.connectionState !== "connected") {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      },
    },
  });
}

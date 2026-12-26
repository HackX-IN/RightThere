/**
 * Joins a real Meet with the bot's account and measures the sound both ways, then leaves. No audio
 * and no words are kept. Run while somebody in the meeting is talking:
 * `node packages/server/test/meet-probe.ts <meeting link>`.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { BrowserContext } from "playwright-core";
import { meetJoiner } from "../src/meet.ts";
import { meetingAccounts } from "../src/meeting-account.ts";
import { Mouth } from "../src/mouth.ts";

const url = process.argv[2] ?? "";
const data = join(homedir(), ".rightthere");
const accounts = meetingAccounts(data);
const account = accounts.meet;
const mouth = new Mouth(join(data, "models", "supertonic-3"));
if (!account.state().signedIn) throw new Error("No bot account is signed in.");

let opened: BrowserContext | undefined;
let blocks = 0;
let peak = 0;
const joiner = meetJoiner(async (context) => {
  opened = context;
  await context.exposeFunction("__probe", (line: string) => console.log(line));
  await context.addInitScript(() => {
    const report = (window as unknown as { __probe: (line: string) => void }).__probe;
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
      constructor(configuration?: RTCConfiguration) {
        super(configuration);
        setInterval(async () => {
          const found: string[] = [];
          for (const one of (await this.getStats()).values()) {
            if (one.kind !== "audio") continue;
            if (one.type === "inbound-rtp") found.push(`stream ${one.ssrc}`);
            if (one.type === "inbound-rtp") {
              found.push(`in ${one.packetsReceived} energy ${one.totalAudioEnergy?.toFixed(4)}`);
              found.push(
                `bytes ${one.bytesReceived} samples ${one.totalSamplesReceived} concealed ${one.concealedSamples} jitter-out ${one.jitterBufferEmittedCount}`,
              );
            }
            if (one.type === "outbound-rtp") found.push(`out ${one.packetsSent}`);
            if (one.type === "media-source") found.push(`mic level ${one.audioLevel?.toFixed(3)}`);
          }
          if (found.length > 0) report(found.join(" | "));
        }, 5000);
      }
    };
  });
}, accounts);

const stop = new AbortController();
const room = await joiner({
  url,
  name: "Assistant (AI)",
  notice: "This is a sound test by an AI assistant. It leaves in a minute.",
  onHeard: (samples) => {
    blocks++;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  },
  onSaid: (speaker, text) =>
    console.log(`caption from ${speaker}: ${text.split(/\s+/).length} words`),
  onWaiting: () => console.log("asked to come in"),
  signal: stop.signal,
});
console.log("inside, notice sent:", room.noticeSent);
const buttons = await opened
  ?.pages()
  .at(-1)
  ?.getByRole("button", { name: /microphone|camera|companion/i })
  .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
console.log("buttons:", JSON.stringify(buttons));
// Meet's own captions show whether it hears the others at all, apart from what reaches our ear.
const page = opened?.pages().at(-1);

for (let turn = 1; turn <= 6; turn++) {
  await new Promise((resolve) => setTimeout(resolve, 7000));
  console.log(`heard ${blocks} blocks, loudest ${peak.toFixed(3)}`);
  peak = 0;
  if (turn % 2 === 0) {
    console.log("speaking now");
    const sound = await mouth.speak("female-1", "Hello, this is a sound test. Can you hear me?");
    await room.speak(sound);
  }
}
// A picture of the meeting, when a second argument says where to keep it.
if (process.argv[3]) await page?.screenshot({ path: process.argv[3] });
await room.leave();
console.log("left");
process.exit(0);

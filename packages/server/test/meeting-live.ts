/**
 * Checks joining, hearing and speaking with the real browser and the real speech model, on a page
 * that stands in for Google Meet. Give the model folder and a 16 kHz WAV file with speech:
 * `node packages/server/test/meeting-live.ts <model folder> <file.wav>`. The ClickUp part, on a
 * stand-in for a SyncUp, checks joining, its captions and leaving.
 */
import { readFileSync } from "node:fs";
import { launchBrowser } from "../src/chrome.ts";
import { Ears } from "../src/ears.ts";
import { meetJoiner } from "../src/meet.ts";
import type { MeetingAccounts } from "../src/meeting-account.ts";
import { Segmenter } from "../src/segmenter.ts";
import { readWav } from "../src/voices.ts";

const [models = "", file = ""] = process.argv.slice(2);
const ears = new Ears(models);
const wav = readFileSync(file);
const MEET_PAGE = `<!doctype html><title>Stand-in</title>
<input aria-label="Your name"><button id="ask">Ask to join</button>
<div id="room" hidden><button aria-label="Chat with everyone">Chat</button><button aria-label="Leave call">Leave</button>
<input aria-label="Send a message"></div><script src="/page.js"></script>`;
const SCRIPT = `
document.getElementById("ask").onclick = async () => {
  const mine = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  const [here, there] = [new RTCPeerConnection(), new RTCPeerConnection()];
  here.onicecandidate = (e) => there.addIceCandidate(e.candidate);
  there.onicecandidate = (e) => here.addIceCandidate(e.candidate);
  const context = new AudioContext();
  const out = context.createMediaStreamDestination();
  for (const track of out.stream.getTracks()) there.addTrack(track, out.stream);
  for (const track of mine.getAudioTracks()) here.addTrack(track, mine);
  await here.setLocalDescription(); await there.setRemoteDescription(here.localDescription);
  await there.setLocalDescription(); await here.setRemoteDescription(there.localDescription);
  document.getElementById("room").hidden = false;
  const lobby = document.getElementById("lobby");
  if (lobby) { lobby.hidden = false; setTimeout(() => { lobby.hidden = true; }, 1000); }
  const sound = await context.decodeAudioData(await (await fetch("/speech.wav")).arrayBuffer());
  setTimeout(() => { const s = context.createBufferSource(); s.buffer = sound; s.connect(out); s.start(); }, 1500);
};
document.querySelector("[aria-label='Send a message'], [contenteditable]").onkeydown = (e) => { if (e.key === "Enter") document.title = e.target.value ?? e.target.textContent; };`;

const join = meetJoiner(async (context) => {
  await context.route("https://meet.google.com/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const policy = { "content-security-policy": "script-src 'self'" };
    if (path === "/page.js") return route.fulfill({ contentType: "text/javascript", body: SCRIPT });
    if (path === "/speech.wav") return route.fulfill({ contentType: "audio/wav", body: wav });
    return route.fulfill({
      contentType: "text/html",
      body: MEET_PAGE,
      headers: policy,
    });
  });
});
const work: Promise<void>[] = [];
const segments = new Segmenter(
  () => console.log("speech starts"),
  (samples) => {
    const began = performance.now();
    work.push(
      ears.transcribe(samples).then((text) => {
        const took = Math.round(performance.now() - began);
        console.log(`heard in ${took} ms (${samples.length / 16_000} s): ${text}`);
      }),
    );
  },
);
const room = await join({
  url: "https://meet.google.com/abc-defg-hij",
  name: "Mira - AI notes",
  notice: "I am an AI",
  onHeard: (samples) => segments.push(samples),
  onWaiting: () => console.log("waiting"),
  signal: AbortSignal.timeout(50_000),
});
console.log("in the room, notice sent:", room.noticeSent, "open:", await room.isOpen());
await new Promise((resolve) => setTimeout(resolve, 9000));
const { pcm, rate } = readWav(wav);
const before = Date.now();
await room.speak({ pcm: pcm.subarray(0, rate * 2 * 2), rate });
console.log("spoke for", Date.now() - before, "ms");
segments.end();
await Promise.all(work);
await room.leave();
console.log("left, open:", await room.isOpen());

const SYNCUP_PAGE = `<!doctype html><title>Stand-in SyncUp</title>
<button id="join">Join SyncUp</button>
<div id="room" hidden>
<div data-test="syncup-video-tile">You</div><div data-test="syncup-video-tile">Sam Lee</div>
<button data-test="syncups-microphone-toggle-button"><svg><use href="#cu3-icon-microphoneOff"></use></svg>mic</button>
<button id="cc">Show captions</button><button aria-label="Open SyncUp thread">Thread</button>
<div class="ql-editor" data-placeholder="Write to Bot test" contenteditable="true"></div>
<div class="ql-editor" data-placeholder="Reply..." contenteditable="true"></div><div class="_captions_x_1"></div>
<button data-test="leave-syncup-button__expanded">Leave</button></div><script src="/page.js"></script>`;
const SYNCUP_SCRIPT = `
document.getElementById("join").onclick = async () => {
  await navigator.mediaDevices.getUserMedia({ audio: true });
  document.getElementById("room").hidden = false;
};
const mic = document.querySelector('[data-test="syncups-microphone-toggle-button"]');
mic.onclick = () => mic.querySelector("use").setAttribute("href", "#cu3-icon-microphone");
document.getElementById("cc").onclick = (event) => {
  event.target.textContent = "Hide captions";
  const box = document.querySelector('[class*="_captions_"]');
  const line = (html) => box.insertAdjacentHTML("beforeend", "<p>" + html + "</p>");
  setTimeout(() => { line("<div>Sam Lee:</div><div>Can you hear me?</div>"); line("<div>Are you there?</div>"); }, 500);
};`;
const bot = meetJoiner(
  async (context) => {
    await context.route("https://app.clickup.com/**", (route) =>
      new URL(route.request().url()).pathname === "/page.js"
        ? route.fulfill({ contentType: "text/javascript", body: SYNCUP_SCRIPT })
        : route.fulfill({ contentType: "text/html", body: SYNCUP_PAGE }),
    );
  },
  {
    clickup: {
      state: () => ({ signedIn: true, signingIn: false }),
      open: async (args: string[]) => (await launchBrowser({ headless: false, args })).newContext(),
    },
  } as unknown as MeetingAccounts,
);
const syncup = await bot({
  url: "https://app.clickup.com/1/chat/r/abc-1/syncup",
  name: "Mira - AI assistant",
  notice: "I am an AI",
  onHeard: () => {},
  onSaid: (speaker, text) => console.log(`captioned: ${speaker}: ${text}`),
  onWaiting: () => console.log("waiting"),
  signal: AbortSignal.timeout(30_000),
});
console.log("in the SyncUp, notice sent:", syncup.noticeSent, "open:", await syncup.isOpen());
await new Promise((resolve) => setTimeout(resolve, 5000));
await syncup.leave();
process.exit(0);

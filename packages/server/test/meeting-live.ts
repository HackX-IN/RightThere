/**
 * Checks joining, hearing and speaking with the real browser and the real speech model, on a page
 * that stands in for Google Meet or Teams. Give the model folder and a 16 kHz WAV file with speech:
 * `node packages/server/test/meeting-live.ts <model folder> <file.wav> [teams]`.
 */
import { readFileSync } from "node:fs";
import { Ears } from "../src/ears.ts";
import { meetJoiner } from "../src/meet.ts";
import { Segmenter } from "../src/segmenter.ts";
import { readWav } from "../src/voices.ts";

const [models = "", file = "", site = "meet"] = process.argv.slice(2);
const ears = new Ears(models);
const wav = readFileSync(file);
const teams = site === "teams";
const MEET_PAGE = `<!doctype html><title>Stand-in</title>
<input aria-label="Your name"><button id="ask">Ask to join</button>
<div id="room" hidden><button aria-label="Chat with everyone">Chat</button><button aria-label="Leave call">Leave</button>
<input aria-label="Send a message"></div><script src="/page.js"></script>`;
const TEAMS_PAGE = `<!doctype html><title>Stand-in</title><button data-tid="joinOnWeb" onclick="">Continue on this browser</button>
<input data-tid="prejoin-display-name-input"><input type="checkbox" checked data-tid="toggle-video">
<button id="ask" data-tid="prejoin-join-button">Join now</button><p id="lobby" hidden>Someone will let you in shortly</p>
<div id="room" hidden><button id="chat-button">Chat</button><button id="hangup-button">Leave</button>
<div data-tid="ckeditor" contenteditable="true"></div></div><script src="/page.js"></script>`;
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
  await context.route(
    teams ? "https://teams.live.com/**" : "https://meet.google.com/**",
    (route) => {
      const path = new URL(route.request().url()).pathname;
      const policy = { "content-security-policy": "script-src 'self'" };
      if (path === "/page.js")
        return route.fulfill({ contentType: "text/javascript", body: SCRIPT });
      if (path === "/speech.wav") return route.fulfill({ contentType: "audio/wav", body: wav });
      return route.fulfill({
        contentType: "text/html",
        body: teams ? TEAMS_PAGE : MEET_PAGE,
        headers: policy,
      });
    },
  );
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
  url: teams ? "https://teams.live.com/meet/9312345678901" : "https://meet.google.com/abc-defg-hij",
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
process.exit(0);

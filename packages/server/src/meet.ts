import type { BrowserContext, Page } from "playwright-core";
import { launchBrowser } from "./chrome.ts";
import { HEARING_RATE } from "./ears.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Sound } from "./voices.ts";

const LOAD_MS = 30_000;
const ADMIT_MS = 10 * 60_000;

export interface MeetingRoom {
  noticeSent: boolean;
  isOpen(): Promise<boolean>;
  /** Resolves when the sound is over. */
  speak(sound: Sound): Promise<void>;
  leave(): Promise<void>;
}

export type JoinMeeting = (options: {
  url: string;
  name: string;
  notice: string;
  /** Samples from -1 to 1 at the rate that the speech model wants. */
  onHeard: (samples: Float32Array) => void;
  onWaiting: () => void;
  signal: AbortSignal;
}) => Promise<MeetingRoom>;

interface PageHooks {
  __botSpeak(base64: string, sampleRate: number): number;
  __botHeard(base64: string): void;
}

/**
 * Joins a Google Meet in a new, signed-out browser window. It says that it is an AI and does not
 * hide that it is automated: if Google or the host refuses, that is the result.
 */
export function meetJoiner(prepare?: (context: BrowserContext) => Promise<void>): JoinMeeting {
  return async ({ url, name, notice, onHeard, onWaiting, signal }) => {
    const browser = await launchBrowser({
      headless: false,
      args: [
        // Keeps the owner's own microphone and camera out of reach of the page.
        "--use-fake-device-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
        "--mute-audio",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
      ],
    });
    const close = () => browser.close().catch(() => {});
    const abort = () => void close();
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const context = await browser.newContext({ locale: "en-US", acceptDownloads: false });
      await context.grantPermissions(["microphone", "camera"], {
        origin: "https://meet.google.com",
      });
      let heard = false;
      await context.exposeFunction("__botHeard", (base64: string) => {
        heard = true;
        const bytes = new Uint8Array(Buffer.from(base64, "base64"));
        onHeard(new Float32Array(bytes.buffer));
      });
      await context.addInitScript(pageHooks, HEARING_RATE);
      await prepare?.(context);
      const page = await context.newPage();
      await enter(page, url, name);
      onWaiting();
      const until = Date.now() + ADMIT_MS;
      const leaveButton = page.getByRole("button", { name: /leave call/i });
      // The waiting room may show the same button, so sound from the call is the proof.
      while (!(heard && (await leaveButton.count()) > 0)) {
        if (Date.now() > until) throw new NotStartedError("Nobody let the bot in.");
        if (await page.getByText(/denied your request|can't join this/i).count()) {
          throw new NotStartedError("The bot was not let in.");
        }
        await page.waitForTimeout(500);
      }
      const noticeSent = await writeNotice(page, notice).catch(() => false);
      return {
        noticeSent,
        isOpen: async () => {
          try {
            return !page.isClosed() && (await leaveButton.count()) > 0;
          } catch {
            return false;
          }
        },
        speak: async ({ pcm, rate }) => {
          const seconds = await page.evaluate(
            ([data, sampleRate]) => (window as unknown as PageHooks).__botSpeak(data, sampleRate),
            [pcm.toString("base64"), rate] as const,
          );
          await page.waitForTimeout(seconds * 1000);
        },
        leave: async () => {
          signal.removeEventListener("abort", abort);
          await leaveButton.click({ timeout: 3000 }).catch(() => {});
          await close();
        },
      };
    } catch (error) {
      await close();
      throw error;
    }
  };
}

async function enter(page: Page, url: string, name: string): Promise<void> {
  try {
    await page.goto(url, { timeout: LOAD_MS });
    await page.getByRole("textbox", { name: /your name/i }).fill(name, { timeout: LOAD_MS });
    await page.getByRole("button", { name: /ask to join|join now/i }).click({ timeout: LOAD_MS });
  } catch {
    throw new NotStartedError(
      "The meeting page did not let a guest ask to join. The meeting may only allow signed-in people.",
    );
  }
}

async function writeNotice(page: Page, notice: string): Promise<boolean> {
  await page.getByRole("button", { name: /chat with everyone/i }).click({ timeout: 8000 });
  const box = page.getByRole("textbox", { name: /send a message/i });
  await box.fill(notice, { timeout: 5000 });
  await box.press("Enter");
  return true;
}

// Runs inside the page, so it must not use anything from this file. It loads no scripts, because
// meeting sites forbid that in their content security policy.
function pageHooks(hearingRate: number): void {
  const hooks = window as unknown as PageHooks;
  if (!navigator.mediaDevices) return;

  let mouth: { context: AudioContext; microphone: MediaStreamAudioDestinationNode } | undefined;
  let ear: { context: AudioContext; tap: ScriptProcessorNode } | undefined;
  let speakUntil = 0;
  const getMouth = () => {
    if (!mouth) {
      const context = new AudioContext();
      mouth = { context, microphone: context.createMediaStreamDestination() };
    }
    return mouth;
  };

  hooks.__botSpeak = (base64, sampleRate) => {
    const { context, microphone } = getMouth();
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const values = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
    const buffer = context.createBuffer(1, Math.max(values.length, 1), sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < values.length; i++) samples[i] = (values[i] ?? 0) / 32_768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(microphone);
    speakUntil = Math.max(speakUntil, context.currentTime);
    source.start(speakUntil);
    speakUntil += buffer.duration;
    return speakUntil - context.currentTime;
  };

  MediaDevices.prototype.getUserMedia = async (constraints = {}) => {
    const stream = new MediaStream();
    if (constraints.audio) {
      for (const track of getMouth().microphone.stream.getAudioTracks()) {
        stream.addTrack(track.clone());
      }
    }
    if (constraints.video) {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      canvas.getContext("2d")?.fillRect(0, 0, 640, 360);
      for (const track of canvas.captureStream(1).getVideoTracks()) stream.addTrack(track);
    }
    return stream;
  };

  // One ear for everybody, so that voices on several tracks arrive as one sound.
  const getEar = () => {
    if (!ear) {
      const context = new AudioContext({ sampleRate: hearingRate });
      // An audio worklet would need a script address, which meeting sites block.
      const tap = context.createScriptProcessor(4096, 1, 1);
      tap.onaudioprocess = (event) => {
        const samples = event.inputBuffer.getChannelData(0);
        const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        hooks.__botHeard(btoa(binary));
      };
      tap.connect(context.destination);
      ear = { context, tap };
    }
    return ear;
  };
  const listen = (track: MediaStreamTrack) => {
    const { context, tap } = getEar();
    const stream = new MediaStream([track]);
    // Chrome sends remote sound to Web Audio only while a media element also plays it.
    const element = new Audio();
    element.muted = true;
    element.srcObject = stream;
    void element.play().catch(() => {});
    const source = context.createMediaStreamSource(stream);
    source.connect(tap);
    track.addEventListener("ended", () => source.disconnect());
  };

  const NativePeerConnection = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends NativePeerConnection {
    constructor(configuration?: RTCConfiguration) {
      super(configuration);
      this.addEventListener("track", ({ track }) => {
        if (track.kind === "audio") listen(track);
      });
    }
  };
}

import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import { launchBrowser } from "./chrome.ts";
import { HEARING_RATE } from "./ears.ts";
import { type MeetingSite, readMeetingLink } from "./meeting-link.ts";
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
  onHeard: (samples: Float32Array, from?: string) => void;
  onWaiting: () => void;
  signal: AbortSignal;
}) => Promise<MeetingRoom>;

interface PageHooks {
  __botSpeak(base64: string, sampleRate: number): number;
  __botHeard(base64: string): void;
}

interface Site {
  /** Gives the name and asks to be let in. */
  enter(page: Page, name: string): Promise<void>;
  /** There only during the call, or while waiting for it. */
  leaveButton(page: Page): Locator;
  waiting?: RegExp;
  refused: RegExp;
  writeNotice(page: Page, notice: string): Promise<void>;
}

const SITES: Record<MeetingSite, Site> = {
  meet: {
    async enter(page, name) {
      await page.getByRole("textbox", { name: /your name/i }).fill(name, { timeout: LOAD_MS });
      await page.getByRole("button", { name: /ask to join|join now/i }).click({ timeout: LOAD_MS });
    },
    leaveButton: (page) => page.getByRole("button", { name: /leave call/i }),
    refused: /denied your request|can't join this/i,
    async writeNotice(page, notice) {
      await page.getByRole("button", { name: /chat with everyone/i }).click({ timeout: 8000 });
      const box = page.getByRole("textbox", { name: /send a message/i });
      await box.fill(notice, { timeout: 5000 });
      await box.press("Enter");
    },
  },
  teams: {
    async enter(page, name) {
      const inBrowser = page.locator('[data-tid="joinOnWeb"]');
      const nameBox = page.locator('[data-tid="prejoin-display-name-input"]');
      await inBrowser.or(nameBox).first().waitFor({ timeout: LOAD_MS });
      if (await inBrowser.count()) await inBrowser.click({ timeout: LOAD_MS });
      // Teams loads its whole app here, which takes much longer than any other page.
      // It refuses a name with any other sign in it.
      const plain = name.replace(/[^\p{L}\p{M}\p{N} \-'._@]/gu, "").trim();
      await nameBox.fill(plain, { timeout: 2 * LOAD_MS });
      const camera = page.locator('input[data-tid="toggle-video"]');
      await camera.uncheck({ timeout: 2000, force: true }).catch(() => {});
      await page.locator('[data-tid="prejoin-join-button"]').click({ timeout: LOAD_MS });
    },
    leaveButton: (page) =>
      page.locator('#hangup-button, [data-tid="call-hangup"], [data-tid="hangup-main-btn"]'),
    waiting: /let you in|waiting for (someone|others|the meeting)|when the meeting starts/i,
    refused:
      /can.t find this meeting|denied access|request to join was declined|you were removed|sign in to join/i,
    async writeNotice(page, notice) {
      await page.locator("#chat-button, [data-tid='chat-button']").first().click({ timeout: 8000 });
      const box = page.locator('[data-tid="ckeditor"][contenteditable="true"]');
      await box.fill(notice, { timeout: 5000 });
      await box.press("Control+Enter");
    },
  },
};

/**
 * Joins a meeting in a new, signed-out browser window. It says that it is an AI and does not hide
 * that it is automated: if the site or the host refuses, that is the result.
 */
export function meetJoiner(prepare?: (context: BrowserContext) => Promise<void>): JoinMeeting {
  const guests = sharedBrowser();
  return async ({ url, name, notice, onHeard, onWaiting, signal }) => {
    const link = readMeetingLink(url);
    if ("problem" in link) throw new NotStartedError(link.problem);
    const site = SITES[link.site];
    const context = await guests.enter();
    let gone: Promise<void> | undefined;
    const close = () => {
      gone ??= guests.leave(context);
      return gone;
    };
    const abort = () => void close();
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      await context.grantPermissions(["microphone", "camera"], {
        origin: new URL(url).origin,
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
      await enter(page, site, url, name);
      onWaiting();
      const until = Date.now() + ADMIT_MS;
      const leaveButton = site.leaveButton(page).first();
      const isWaiting = async () => site.waiting !== undefined && (await shows(page, site.waiting));
      // The waiting room may show the same button, so sound from the call is the proof.
      while (!(heard && (await leaveButton.count()) > 0 && !(await isWaiting()))) {
        if (Date.now() > until) throw new NotStartedError("Nobody let the bot in.");
        if (await shows(page, site.refused)) {
          throw new NotStartedError("The bot was not let in.");
        }
        await page.waitForTimeout(500);
      }
      const noticeSent = await site.writeNotice(page, notice).then(
        () => true,
        () => false,
      );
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

/**
 * One browser for all the guests, each in a window with its own cookies and storage, because a
 * browser for each of them costs much more memory. It closes with the last guest.
 */
function sharedBrowser() {
  let browser: Promise<Browser> | undefined;
  let count = 0;
  const release = async () => {
    if (--count > 0 || !browser) return;
    const closing = browser;
    browser = undefined;
    await closing.then((open) => open.close()).catch(() => {});
  };
  return {
    async enter(): Promise<BrowserContext> {
      count++;
      try {
        browser ??= launch();
        const open = await browser;
        return await open.newContext({ locale: "en-US", acceptDownloads: false });
      } catch (error) {
        await release();
        throw error;
      }
    },
    async leave(context: BrowserContext): Promise<void> {
      await context.close().catch(() => {});
      await release();
    },
  };
}

const launch = () =>
  launchBrowser({
    headless: false,
    args: [
      // Keeps the owner's own microphone and camera out of reach of the page.
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--mute-audio",
      // The app shows the meeting. Its window is needed, because Meet and Teams want a real one,
      // but not in the owner's way.
      "--window-position=-32000,-32000",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
    ],
  });

const shows = async (page: Page, text: RegExp) =>
  (await page.getByText(text).filter({ visible: true }).count()) > 0;

async function enter(page: Page, site: Site, url: string, name: string): Promise<void> {
  try {
    await page.goto(url, { timeout: LOAD_MS, waitUntil: "domcontentloaded" });
    await site.enter(page, name);
  } catch {
    throw new NotStartedError(
      "The meeting page did not let a guest ask to join. The meeting may only allow signed-in people.",
    );
  }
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

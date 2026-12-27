import type { Browser, BrowserContext, Locator, Page } from "playwright-core";
import { launchBrowser } from "./chrome.ts";
import { HEARING_RATE } from "./ears.ts";
import type { MeetingAccounts } from "./meeting-account.ts";
import { type MeetingSite, readMeetingLink } from "./meeting-link.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Sound } from "./voices.ts";

const LOAD_MS = 30_000;
const ADMIT_MS = 10 * 60_000;

export interface MeetingRoom {
  noticeSent: boolean;
  isOpen(): Promise<boolean>;
  /** How many are in the call, the bot among them, as far as the page shows. */
  people?(): Promise<number>;
  /** The meeting itself, for the app to show. */
  page?: Page;
  /** Resolves when the sound is over. */
  speak(sound: Sound): Promise<void>;
  leave(): Promise<void>;
  /** Why it is no longer open, when that is worth telling the owner. */
  problem?(): string;
}

export type JoinMeeting = (options: {
  url: string;
  name: string;
  /** Who the others see in the bot's video: its name and its own colour. */
  face?: { name: string; color: string };
  notice: string;
  /** Samples from -1 to 1 at the rate that the speech model wants. */
  onHeard: (samples: Float32Array, from?: string) => void;
  /** Words that the meeting itself wrote down in its captions, with who said them. */
  onSaid?: (speaker: string, text: string) => void;
  onWaiting: () => void;
  signal: AbortSignal;
}) => Promise<MeetingRoom>;

interface Tile {
  hearingRate: number;
  name: string;
  color: string;
}

interface PageHooks {
  __botSpeak(base64: string, sampleRate: number): number;
  __botHeard(base64: string): void;
  __botSaid(speaker: string, text: string): void;
  /** Whether the bot is talking, or has only just stopped. */
  __botSpeaking(): boolean;
  __botReading?: boolean;
}

interface Site {
  /** The site lets nobody in without an account, so the bot needs its own. */
  needsAccount: boolean;
  /**
   * What shows that the bot is inside: the call's own sound, where its waiting room has the same
   * button as the call, or else the button alone.
   */
  proof: "sound" | "button";
  /** Gives the name, if asked, and asks to be let in. */
  /** `asked` runs when the page wants a name, which a signed-in account is never asked for. */
  enter(page: Page, name: string, asked: () => Promise<void>): Promise<void>;
  /** There only during the call, or while waiting for it. */
  leaveButton(page: Page): Locator;
  waiting?: RegExp;
  refused: RegExp;
  /** Told to the owner when the page never offered a way in. */
  noEntry: string;
  unmute(page: Page): Promise<void>;
  captionsOn(page: Page): Promise<boolean>;
  captions(page: Page): Promise<void>;
  alone(page: Page): Promise<boolean>;
  writeNotice(page: Page, notice: string): Promise<void>;
}

/** What Meet shows when the bot is the only one left, put out, cut off, or asked into a side room. */
const ALONE = /you're the only one here|no one else is (here|in this meeting)/i;
const CUT_OFF = /trying to reconnect|reconnecting|you lost your network connection/i;
/** How long a lost connection has to come back. */
const RECONNECT_MS = 90_000;
const REMOVED = /you've been removed|you were removed|removed you from/i;
/** Long enough for somebody whose connection dropped to come back. */
const ALONE_MS = 90_000;

const SYNCUP_LEAVE = '[data-test="leave-syncup-button__expanded"]';
const SYNCUP_CAPTIONS = /^show captions$/i;

const SITES: Record<MeetingSite, Site> = {
  meet: {
    needsAccount: false,
    proof: "sound",
    noEntry:
      "The meeting page did not let a guest ask to join. The meeting may only allow signed-in people.",
    unmute: async (page) => {
      await page
        .getByRole("button", { name: /turn on microphone|^unmute/i })
        .first()
        .click({ timeout: 1000 })
        .catch(() => {});
    },
    captionsOn: async (page) => (await page.getByRole("region", { name: /captions/i }).count()) > 0,
    captions: readCaptions,
    alone: (page) => shows(page, ALONE),
    async enter(page, name, asked) {
      // A guest types a name first. A signed-in account already has one.
      const nameBox = page.getByRole("textbox", { name: /your name/i });
      const join = page.getByRole("button", { name: /ask to join|join now/i });
      await nameBox.or(join).first().waitFor({ timeout: LOAD_MS });
      if (await nameBox.count()) {
        await asked();
        await nameBox.fill(name, { timeout: LOAD_MS });
      }
      await join.click({ timeout: LOAD_MS });
    },
    leaveButton: (page) => page.getByRole("button", { name: /leave call/i }),
    // The waiting room has the call's own button and sound, and only these words tell it apart.
    waiting:
      /please wait until a meeting host|wait(ing)? for (the|a) host|asking to be let in|someone (in the call )?(will|should) let you in/i,
    refused: /denied your request|can't join this/i,
    async writeNotice(page, notice) {
      await page.getByRole("button", { name: /chat with everyone/i }).click({ timeout: 8000 });
      const box = page.getByRole("textbox", { name: /send a message/i });
      await box.fill(notice, { timeout: 5000 });
      await box.press("Enter");
    },
  },
  clickup: {
    needsAccount: true,
    proof: "button",
    refused: /you don't have (access|permission) to (this|view)/i,
    noEntry:
      "ClickUp showed no SyncUp to join. Check that the bot's account was invited to that channel.",
    async enter(page, _name, asked) {
      const join = page.getByRole("button", { name: /^join syncup$/i });
      const login = page.getByRole("button", { name: /^log in$/i });
      // With the preview switched off in ClickUp there is no button to press.
      await join.or(page.locator(SYNCUP_LEAVE)).or(login).first().waitFor({ timeout: LOAD_MS });
      if ((await login.count()) > 0) {
        await asked();
        throw new NotStartedError(
          "The bot's ClickUp sign-in has run out. Sign in again under Settings, Meetings.",
        );
      }
      if ((await join.count()) > 0) await join.first().click({ timeout: LOAD_MS });
    },
    leaveButton: (page) => page.locator(SYNCUP_LEAVE),
    // Its buttons have no words, only a picture that says whether the thing is off.
    unmute: async (page) => {
      await switchOn(page, "syncups-microphone-toggle-button");
      await switchOn(page, "syncups-camera-toggle-button");
    },
    captionsOn: async (page) =>
      (await page.getByRole("button", { name: SYNCUP_CAPTIONS }).count()) === 0,
    async captions(page) {
      await page
        .getByRole("button", { name: SYNCUP_CAPTIONS })
        .click({ timeout: 8000 })
        .catch(() => {});
      await page.evaluate(watchCaptions, "clickup" as const).catch(() => {});
    },
    // One picture per person, the bot's own among them.
    alone: async (page) => (await page.locator('[data-test="syncup-video-tile"]').count()) === 1,
    async writeNotice(page, notice) {
      await page.getByRole("button", { name: /open syncup thread/i }).click({ timeout: 8000 });
      // The thread's box comes after the channel's, a moment later: it is the one that says Reply.
      const box = page
        .locator('[data-placeholder^="Reply"] .ql-editor, .ql-editor[data-placeholder^="Reply"]')
        .first();
      await box.fill(notice, { timeout: 5000 });
      await box.press("Enter");
    },
  },
};

async function switchOn(page: Page, id: string): Promise<void> {
  const button = page.locator(`[data-test="${id}"]`).first();
  const icon = await button
    .locator("use")
    .first()
    .evaluate((use) => use.getAttribute("href") ?? use.getAttribute("xlink:href"), undefined, {
      timeout: 1000,
    })
    .catch(() => null);
  if (icon?.endsWith("Off")) await button.click({ timeout: 2000 }).catch(() => {});
}

/**
 * Joins a meeting in a browser of its own, without a window: signed out, or with the bot's own account. It says that it is an AI and does not hide that it is automated: if the site or the host
 * refuses, that is the result.
 */
export function meetJoiner(
  prepare?: (context: BrowserContext) => Promise<void>,
  accounts?: MeetingAccounts,
): JoinMeeting {
  const guests = sharedBrowser();
  // Both sites sign in within one browser profile, which one meeting at a time can use.
  let taken = false;
  return async ({ url, name, face, notice, onHeard, onSaid, onWaiting, signal }) => {
    const link = readMeetingLink(url);
    if ("problem" in link) throw new NotStartedError(link.problem);
    const site = SITES[link.site];
    // One account can be in one place once, so a second bot comes as a guest.
    const account = accounts?.[link.site];
    const own = account?.state().signedIn && !taken ? account : undefined;
    if (site.needsAccount && !own) {
      throw new NotStartedError(
        taken
          ? "The bot's account is already in another meeting."
          : "This meeting needs your bot's account. Sign in under Settings, Meetings.",
      );
    }
    if (own) taken = true;
    const context = own
      ? await own.open(BROWSER_ARGS).catch((error) => {
          taken = false;
          throw error;
        })
      : await guests.enter();
    let gone: Promise<void> | undefined;
    const close = () => {
      gone ??= own
        ? context
            .close()
            .catch(() => {})
            .then(() => {
              taken = false;
            })
        : guests.leave(context);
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
        // Where sound does arrive next to captions, one of them is enough.
        if (site.proof === "button") return;
        const bytes = new Uint8Array(Buffer.from(base64, "base64"));
        onHeard(new Float32Array(bytes.buffer));
      });
      await context.exposeFunction("__botSaid", (speaker: unknown, text: unknown) => {
        if (typeof speaker !== "string" || typeof text !== "string") return;
        onSaid?.(speaker.slice(0, 80), text.slice(0, 2_000));
      });
      await context.addInitScript(pageHooks, {
        hearingRate: HEARING_RATE,
        name: face?.name ?? "",
        color: /^#[0-9a-f]{6}$/i.test(face?.color ?? "") ? (face?.color as string) : "#8f6bff",
      });
      await prepare?.(context);
      const page = await context.newPage();
      // Looked for before anything is typed: a signed-in account is never asked for its name.
      await enter(page, site, url, name, async () => {
        if (!own) return;
        await own.forget();
        throw new NotStartedError(
          `The bot's ${link.site === "meet" ? "Google" : "ClickUp"} sign-in has run out. Sign in again under Settings, Meetings.`,
        );
      });
      onWaiting();
      const until = Date.now() + ADMIT_MS;
      const leaveButton = site.leaveButton(page).first();
      const isWaiting = async () => site.waiting !== undefined && (await shows(page, site.waiting));
      // The waiting room may show the same button, so there sound from the call is the proof.
      const inside = async () =>
        (heard || site.proof === "button") &&
        (await leaveButton.count()) > 0 &&
        !(await isWaiting());
      while (!(await inside())) {
        if (Date.now() > until) throw new NotStartedError("Nobody let the bot in.");
        if (await shows(page, site.refused)) {
          throw new NotStartedError("The bot was not let in.");
        }
        await page.waitForTimeout(500);
      }
      // An account that joined muted before stays muted, and then nobody hears the bot.
      await site.unmute(page);
      const noticeSent = await site.writeNotice(page, notice).then(
        () => true,
        () => false,
      );
      // Meet's sound stays silent in a browser that a program runs, but its captions do not.
      await site.captions(page);
      // From here on leaving goes through `leave`, which tells the meeting. Closing the browser
      // under it would leave a ghost in the call for minutes.
      signal.removeEventListener("abort", abort);
      let aloneSince = 0;
      let cutSince = 0;
      let rejoined = false;
      let problem = "";
      return {
        noticeSent,
        isOpen: async () => {
          try {
            if (page.isClosed()) return false;
            if (await shows(page, REMOVED)) problem = "Somebody took the bot out of the meeting.";
            // A lost network is waited for, and Meet's offer to come back is taken once.
            const cut =
              (await shows(page, CUT_OFF)) || (await page.evaluate(() => !navigator.onLine));
            cutSince = cut ? cutSince || Date.now() : 0;
            const back = page.getByRole("button", { name: /^rejoin$/i });
            if (!rejoined && !problem && (await back.count()) > 0) {
              rejoined = true;
              await back.first().click({ timeout: 3000 });
              return true;
            }
            if ((await leaveButton.count()) === 0) {
              if (cutSince && Date.now() - cutSince < RECONNECT_MS) return true;
              if (cutSince) problem = "The connection was lost.";
              return false;
            }
            // Asked into a breakout room, the bot goes where the people are.
            if (link.site === "meet") {
              await page
                .getByRole("button", { name: /join (breakout )?room|join now/i })
                .first()
                .click({ timeout: 300 })
                .catch(() => {});
            }
            // An empty call stays open for hours, so the bot goes when everybody else has.
            aloneSince = (await site.alone(page)) ? aloneSince || Date.now() : 0;
            if (aloneSince && Date.now() - aloneSince > ALONE_MS) return false;
            // Captions can be switched off by a key press or the site, and are how the bot hears.
            if (!(await site.captionsOn(page))) await site.captions(page);
            return true;
          } catch {
            return false;
          }
        },
        problem: () => problem,
        page,
        people: () =>
          page.evaluate(
            (selector) => {
              const tiles = [...document.querySelectorAll(selector)];
              return new Set(tiles.map((tile) => tile.getAttribute("data-participant-id") ?? tile))
                .size;
            },
            link.site === "meet" ? "[data-participant-id]" : '[data-test="syncup-video-tile"]',
          ),
        speak: async ({ pcm, rate }) => {
          // A host can mute anybody. Without this the bot would talk to nobody.
          await site.unmute(page);
          const seconds = await page.evaluate(
            ([data, sampleRate]) => (window as unknown as PageHooks).__botSpeak(data, sampleRate),
            [pcm.toString("base64"), rate] as const,
          );
          await page.waitForTimeout(seconds * 1000);
        },
        leave: async () => {
          // Whatever lies over the button, such as a notice about the camera, goes first.
          await page.keyboard.press("Escape").catch(() => {});
          await leaveButton.click({ timeout: 3000, force: true }).catch(() => {});
          // Meet asks a host whether to end the call for all. The bot only ever takes itself out.
          await page
            .getByRole("button", { name: /just leave|leave (the )?call$/i })
            .first()
            .click({ timeout: 1000 })
            .catch(() => {});
          await page.waitForTimeout(1000).catch(() => {});
          // Leaving the page also hangs up, should the button not have worked.
          await page.goto("about:blank", { timeout: 3000 }).catch(() => {});
          await close();
        },
      };
    } catch (error) {
      await close();
      throw error;
    }
  };
}

/** Turns Meet's captions on. */
async function readCaptions(page: Page): Promise<void> {
  const region = page.getByRole("region", { name: /captions/i });
  for (let tries = 0; tries < 3 && (await region.count()) === 0; tries++) {
    // Meet's own shortcut. A click on the picture first, so that no text box takes the letter.
    await page
      .locator("body")
      .click({ position: { x: 300, y: 200 }, timeout: 1_000 })
      .catch(() => {});
    await page.keyboard.press("c");
    await page.waitForTimeout(1_500);
  }
  await page.evaluate(watchCaptions, "meet" as const).catch(() => {});
}

// Runs inside the page, so it must not use anything from this file. Passes each finished piece of
// the captions on, without the bot's own.
function watchCaptions(site: "meet" | "clickup"): void {
  const hooks = window as unknown as PageHooks;
  // Turning captions on again must not start a second reader that reports every word twice.
  if (hooks.__botReading) return;
  hooks.__botReading = true;
  const seen = new WeakMap<Element, { text: string; since: number; sent: number }>();
  const speakers = new WeakMap<Element, string>();
  const own = new Set<string>();
  const lines = (element: Element) =>
    // biome-ignore lint/performance/useDomNodeTextContent: the line breaks of the rendered text are what parts them.
    (element as HTMLElement).innerText.split("\n").filter(Boolean);
  const meet = () => {
    let list = document.querySelector('[role="region"][aria-label*="aption"]');
    while (list?.children.length === 1) list = list.firstElementChild;
    return [...(list?.children ?? [])].map((entry) => {
      // The speaker's name stands on the first line, their words below it.
      const [speaker = "", ...rest] = lines(entry);
      return { entry, speaker: speaker === "You" ? "" : speaker, text: rest.join(" ").trim() };
    });
  };
  const clickup = () => {
    // The names under everybody else's picture. The bot's own says "You".
    const others = new Set(
      [...document.querySelectorAll('[data-test="syncup-video-tile"]')].map((tile) =>
        (lines(tile).at(-1) ?? "").trim().toLowerCase(),
      ),
    );
    others.delete("you");
    let current = "";
    const box = document.querySelector('[class*="_captions_"]');
    return [...(box?.children ?? [])].map((entry) => {
      // A name, with a colon, stands only above the first line that somebody says.
      const parts = lines(entry).map((part) => part.trim());
      const named = parts.findIndex((part) => part.endsWith(":"));
      current = named < 0 ? (speakers.get(entry) ?? current) : (parts[named] ?? "").slice(0, -1);
      speakers.set(entry, current);
      // ClickUp captions the bot too, under its account's name, which no other picture has.
      if (current && hooks.__botSpeaking() && !others.has(current.toLowerCase())) own.add(current);
      const text = parts.slice(named + 1).join(" ");
      return { entry, speaker: own.has(current) ? "" : current, text };
    });
  };
  const read = site === "meet" ? meet : clickup;
  setInterval(() => {
    for (const { entry, speaker, text } of read()) {
      if (!speaker || !text) continue;
      const state = seen.get(entry) ?? { text: "", since: 0, sent: 0 };
      seen.set(entry, state);
      if (text !== state.text) {
        state.text = text;
        state.since = Date.now();
        continue;
      }
      // A line is rewritten while somebody talks, so it is taken once it has stood still. One that
      // already ends like a sentence needs less waiting.
      const words = text.split(/\s+/);
      // A name alone is the start of something: the question usually follows in a moment.
      const still = words.length - state.sent <= 2 ? 1_500 : /[.?!]$/.test(text) ? 500 : 1_000;
      if (Date.now() - state.since < still || words.length === state.sent) continue;
      if (words.length > state.sent) hooks.__botSaid(speaker, words.slice(state.sent).join(" "));
      state.sent = words.length;
    }
  }, 250);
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

/** For every browser that goes into a meeting. */
const BROWSER_ARGS = [
  // Keeps the owner's own microphone and camera out of reach of the page.
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
  "--mute-audio",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
];

// No window of its own: the app shows the meeting in the bot's browser panel.
const launch = () => launchBrowser({ headless: true, args: BROWSER_ARGS });

const shows = async (page: Page, text: RegExp) =>
  (await page.getByText(text).filter({ visible: true }).count()) > 0;

async function enter(
  page: Page,
  site: Site,
  url: string,
  name: string,
  asked: () => Promise<void>,
): Promise<void> {
  try {
    await page.goto(url, { timeout: LOAD_MS, waitUntil: "domcontentloaded" });
    await site.enter(page, name, asked);
  } catch (error) {
    if (error instanceof NotStartedError) throw error;
    if (await shows(page, site.refused).catch(() => false)) {
      throw new NotStartedError(
        "The meeting turned the bot away before it could ask to join. A meeting site can refuse a browser that a program runs.",
      );
    }
    throw new NotStartedError(site.noEntry);
  }
}

// Runs inside the page, so it must not use anything from this file. It loads no scripts, because
// meeting sites forbid that in their content security policy.
function pageHooks({ hearingRate, name, color }: Tile): void {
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

  // The bot's own colour, two eyes and its name, so that nobody takes it for a person.
  const drawFace = (pen: CanvasRenderingContext2D | null) => {
    if (!pen) return;
    pen.fillStyle = "#17171a";
    pen.fillRect(0, 0, 640, 360);
    pen.fillStyle = color;
    pen.beginPath();
    pen.roundRect(240, 60, 160, 176, [80, 80, 36, 36]);
    pen.fill();
    for (const x of [290, 350]) {
      pen.fillStyle = "#ffffff";
      pen.beginPath();
      pen.arc(x, 138, 21, 0, 7);
      pen.fill();
      pen.fillStyle = "#17171a";
      pen.beginPath();
      pen.arc(x + 3, 141, 10, 0, 7);
      pen.fill();
    }
    pen.fillStyle = "#f4f4f5";
    pen.font = "600 30px system-ui, sans-serif";
    pen.textAlign = "center";
    pen.fillText(name ? `${name} · AI assistant` : "AI assistant", 320, 296, 600);
  };

  hooks.__botSpeaking = () => !!mouth && mouth.context.currentTime < speakUntil + 4;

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
      const draw = () => drawFace(canvas.getContext("2d"));
      draw();
      // A still picture is only sent on when it is drawn again.
      setInterval(draw, 1_000);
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

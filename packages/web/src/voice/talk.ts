import type { Recording } from "./recorder.ts";

export type TalkState =
  | { at: "idle" }
  /** `open` when nobody holds the keys: it ends by itself when the owner stops speaking. */
  | { at: "listening"; levels: number[]; open?: boolean }
  | { at: "writing" }
  /** What was heard, shortly before it is sent. */
  | { at: "ready"; text: string }
  | { at: "thinking"; asked: string }
  | { at: "speaking"; said: string; canInterrupt: boolean }
  /** An action is read back. Once `isRead`, the owner may answer: with the keys held, unless `open`. */
  | { at: "asking"; say: string; answers: string[]; isRead: boolean; open?: boolean }
  /** Approved, and about to be done unless the owner takes it back. */
  | { at: "approved"; say: string }
  | { at: "doing"; say: string }
  /** The last word on this turn. It goes away by itself. */
  | { at: "over"; text: string; problem?: boolean };

/** A sound that is playing. */
export interface Playing {
  pause: () => void;
  resume: () => void;
}

/** One waiting action that the owner may approve by voice. The server judges what they say to it. */
export interface Offer {
  token: string;
  tier: string;
  /** The read-back, in the pieces it is spoken in. */
  say: string[];
  answers: string[];
}

export interface TalkParts {
  record: (heard: (level: number) => void) => Promise<Recording>;
  /** `over` is what the bot was saying meanwhile, so that its own words are not taken for the owner's. */
  hear: (
    audio: File,
    over: string,
    signal: AbortSignal,
  ) => Promise<{ text: string; stop: boolean }>;
  /** The owner began to speak: what the answer needs is loaded meanwhile. */
  prepare: () => void;
  /** Whether words that `hear` did not know as a stop still mean one. A model decides that. */
  meansStop: (text: string, signal: AbortSignal) => Promise<boolean>;
  /** Sends the words, and gives the replies to follow. */
  ask: (text: string) => Promise<number[]>;
  /** Ends the task, not only the speech. */
  stopTask: () => Promise<unknown>;
  spoken: (
    place: { messageId: number; sentence: number; plain: boolean },
    signal: AbortSignal,
  ) => Promise<{ text: string; sound?: Blob } | null>;
  /** The replies of bots that these replies handed over to, once these are written. */
  handedOver: (replies: number[], signal: AbortSignal) => Promise<number[]>;
  /** Plays to the end, and returns whether all of it was heard. Without `sound` a voice of the system says the text. */
  play: (
    piece: { text: string; sound?: Blob },
    signal: AbortSignal,
    started: (playing: Playing) => void,
  ) => Promise<boolean>;
  /** The next action of these replies to approve by voice, or that something waits for a click. */
  offer: (replies: number[]) => Promise<({ click: false } & Offer) | { click: true } | null>;
  readBack: (
    place: { messageId: number; token: string; piece: number },
    signal: AbortSignal,
  ) => Promise<{ text: string; sound?: Blob }>;
  readToEnd: (token: string) => Promise<unknown>;
  /** Only for what was recorded for this offer after it was read to its end. */
  answer: (
    audio: File,
    token: string,
    signal: AbortSignal,
  ) => Promise<{
    outcome: "yes" | "no" | "again" | "other" | "stop" | "late";
    text: string;
    replies: number[];
  }>;
  carryOut: (token: string) => Promise<number[]>;
  /** Whether the microphone listens while the bot speaks. */
  canInterrupt: () => boolean;
  /** Whether one press starts a conversation that goes on until the owner ends it. */
  isHandsFree: () => boolean;
}

const BARS = 32;
/** Time to read what was heard and to take it back. The server does nothing but look meanwhile. */
const PREVIEW_MS = 2_500;
/** How long an answer to a read-back is waited for. The server has the same limit. */
const ANSWER_MS = 30_000;
const FAREWELL_MS = 3_500;
/** Shorter than this is a slip of the finger. */
const SHORTEST = 0.4;
/** As many as the server takes in one question. */
const MAX_REPLIES = 20;
/** The microphone never stays open by accident, for example when the release of the key was missed. */
const LONGEST = 90;
const SILENT_SECONDS = 6;
/** A conversation nobody goes on with ends by itself, and with it the open microphone. */
const ALONE_SECONDS = 60;
/** So long a pause ends what the owner says. Shorter ones are for breathing and thinking. */
const PAUSE_SECONDS = 0.9;
/** After this much quiet the words are written down already, in case the owner is done. */
const EARLY_FRAMES = 4;
/** Kept from before the first loud moment, so that the first word is whole. */
const LEAD_SECONDS = 0.5;
/** A room this much quieter than a voice is only a room. */
const ABOVE_ROOM = 2;
const ROOM_FRAMES = 30;
const KNOWN_FRAMES = 12;
/** After this many things that were no words, the microphone is not the owner's. */
const MAX_NOISES = 6;
/** The loudspeaker may still be saying the last word. The server waits for the same. */
const ECHO_MS = 450;
/** Of the loudness that the recorder reports each tenth of a second. */
const LOUD = 0.14;
const VOICE_FRAMES = 2;
const QUIET_FRAMES = 7;
const INTERRUPTION_FRAMES = 60;

const BY_CARD = "It waits for you in the chat.";
const HOLD = "Hold the keys while you speak.";
/** What cannot be undone, and paying: an open microphone also hears a television. */
const NEEDS_KEYS = new Set(["high", "pay"]);

/**
 * One owner talking with one chat. Hands-free, one press starts a conversation: speak, hear the answer,
 * speak again, until the keys are pressed once more. Otherwise: hold, speak, let go, hear the answer.
 * The microphone's sound goes to our own server in memory and is never kept. Words approve something
 * only when they were said right after that one action was read aloud, and what cannot be undone only
 * with the keys held (decisions 79 and 96).
 */
export class Talk {
  readonly #parts: TalkParts;
  readonly #listeners = new Set<() => void>();
  #state: TalkState = { at: "idle" };
  /** Ends whatever goes on: a recording, a sending that did not happen yet, or the speech. */
  #turn = new AbortController();
  /** With whether the keys were really let go, which shows that somebody held them. */
  #release: ((wasHeld: boolean) => void) | undefined;
  #asking: { offer: Offer; replies: number[] } | undefined;
  #sendNow: (() => void) | undefined;
  /** Sent, and still easy to take back. */
  #sent: Promise<unknown> | undefined;
  /** What was sent last is on its way or being stopped, and the next words wait for that. */
  #busy: Promise<unknown> = Promise.resolve();
  /** A hands-free conversation goes on: after each answer it listens again. */
  #isOpen = false;
  #noises = 0;
  readonly #room: number[] = [];

  constructor(parts: TalkParts) {
    this.#parts = parts;
  }

  state = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /**
   * The keys went down. While it listens, a second press does what letting go does, and in a
   * hands-free conversation it ends that. While the bot works or speaks, the owner gets the word.
   */
  press(): void {
    if (this.#state.at === "listening") {
      if (this.#state.open) this.cancel();
      else this.#release?.(false);
      return;
    }
    const asking = this.#asking;
    this.#isOpen = this.#parts.isHandsFree();
    this.#noises = 0;
    // Saying it again replaces what was only just sent. An answer to a read-back replaces nothing.
    if (asking) this.#sent = undefined;
    else this.#takeBack();
    this.#parts.prepare();
    void this.#listen(this.#begin(), asking, this.#isOpen && !asking);
  }

  release(): void {
    const now = this.#state;
    // Nobody holds the keys of a conversation that listens by itself.
    if ((now.at === "listening" || now.at === "asking") && now.open) return;
    this.#release?.(true);
  }

  sendNow(): void {
    this.#sendNow?.();
  }

  /** Says something instead of listening. */
  tell(text: string): void {
    this.#isOpen = false;
    void this.#end(text, this.#begin(), true);
  }

  /** Nothing more is recorded, sent or spoken. A task goes on, unless it was sent only just now. */
  cancel(): void {
    this.#isOpen = false;
    this.#takeBack();
    this.#begin();
    this.#set({ at: "idle" });
  }

  #takeBack(): void {
    const sent = this.#sent;
    this.#sent = undefined;
    if (!sent) return;
    // It may still be on its way, and a stop that overtakes it would stop nothing.
    this.#busy = sent.then(() => this.#parts.stopTask()).catch(() => {});
  }

  async stop(): Promise<void> {
    const signal = this.#begin();
    this.#isOpen = false;
    this.#sent = undefined;
    try {
      await this.#busy;
      await this.#parts.stopTask();
      if (!signal.aborted) await this.#end("Stopped.", signal);
    } catch (error) {
      if (!signal.aborted) await this.#end(told(error, "It could not be stopped."), signal, true);
    }
  }

  #begin(): AbortSignal {
    this.#turn.abort();
    this.#turn = new AbortController();
    this.#release = undefined;
    this.#sendNow = undefined;
    this.#asking = undefined;
    return this.#turn.signal;
  }

  #set(state: TalkState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  async #end(text: string, signal: AbortSignal, problem = false): Promise<void> {
    this.#set({ at: "over", text, ...(problem && { problem }) });
    await passed(FAREWELL_MS, signal);
    if (!signal.aborted) await this.#goOn(signal);
  }

  /** The turn is over. A conversation listens for the next one. */
  async #goOn(signal: AbortSignal): Promise<void> {
    if (!this.#isOpen) return this.#set({ at: "idle" });
    await passed(ECHO_MS, signal);
    if (signal.aborted) return;
    this.#parts.prepare();
    await this.#listen(this.#begin(), undefined, true);
  }

  /** `open`: nobody holds the keys, so a pause ends what the owner says. */
  async #listen(
    signal: AbortSignal,
    asking?: { offer: Offer; replies: number[] },
    open = false,
  ): Promise<void> {
    const shown = this.#state;
    // The action that is asked about stays on the screen while it is answered.
    const isShown = open && asking && shown.at === "asking";
    if (!isShown) this.#set({ at: "listening", levels: [], ...(open && { open }) });
    const ear = new Ear(this.#room);
    const over = new Promise<boolean>((resolve) => {
      this.#release = resolve;
      signal.addEventListener("abort", () => resolve(false), { once: true });
    });
    let recording: Recording | undefined;
    let heardAt = 0;
    let early: { words: ReturnType<TalkParts["hear"]>; drop: () => void } | undefined;
    try {
      recording = await this.#parts.record((level) => {
        if (signal.aborted) return;
        if (this.#state.at === "listening") {
          const levels = [...this.#state.levels.slice(1 - BARS), level];
          this.#set({ ...this.#state, levels });
        } else if (!isShown) return;
        const seconds = recording?.seconds() ?? 0;
        if (open) {
          const heard = ear.hear(level);
          if (heard === "nothing") recording?.keepLast(LEAD_SECONDS);
          // An answer to a read-back is judged from its whole recording.
          if (ear.quiet === 0) {
            early?.drop();
            early = undefined;
          } else if (ear.quiet === EARLY_FRAMES && ear.hasHeard && recording && !asking) {
            const going = new AbortController();
            const words = this.#parts.hear(
              recording.soFar(),
              "",
              AbortSignal.any([signal, going.signal]),
            );
            words.catch(() => {});
            early = { words, drop: () => going.abort() };
          }
          const isAlone = ear.waited >= (asking ? ANSWER_MS / 1_000 : ALONE_SECONDS);
          if (heard === "over" || seconds >= LONGEST || isAlone) this.#release?.(false);
          return;
        }
        if (level > LOUD) heardAt = seconds;
        if (seconds >= LONGEST || seconds - heardAt >= SILENT_SECONDS) this.#release?.(false);
      });
    } catch {
      if (signal.aborted) return;
      this.#isOpen = false;
      return this.#end(
        "RightThere may not use the microphone. Allow it in Settings, General, then try again.",
        signal,
        true,
      );
    }
    try {
      const wasHeld = await over;
      if (signal.aborted) return;
      this.#release = undefined;
      if (open && !ear.hasHeard) {
        this.#asking = undefined;
        if (asking) return await this.#end(`Nothing was approved. ${BY_CARD}`, signal);
        return this.cancel();
      }
      if (!open && recording.seconds() < SHORTEST) return await this.#end(HOLD, signal);
      if (asking && !wasHeld && !open) {
        return await this.#end(`Nothing was approved. ${HOLD}`, signal);
      }
      const audio = recording.finish();
      this.#set({ at: "writing" });
      const heard = asking
        ? await this.#answer(audio, asking, signal)
        : await (early?.words ?? this.#parts.hear(audio, "", signal)).catch((error: unknown) => {
            if (!open) throw error;
            return { text: "", stop: false };
          });
      if (signal.aborted || !heard) return;
      const { text, stop } = heard;
      if (open && !text && !stop) {
        // A cough, or a door.
        if (++this.#noises < MAX_NOISES) return await this.#goOn(signal);
        this.#isOpen = false;
        return await this.#end("I could not hear words. Press the keys to talk again.", signal);
      }
      this.#noises = 0;
      if (stop) return void this.stop();
      this.#set({ at: "ready", text });
      // Answers at once unless a bot is at work here, and then the words would wait for it anyway.
      const isStop = await this.#parts.meansStop(text, signal).catch(() => false);
      if (signal.aborted) return;
      if (isStop) return void this.stop();
      await this.#busy;
      if (signal.aborted) return;
      const asked = this.#parts.ask(text);
      this.#busy = asked.catch(() => {});
      this.#sent = asked;
      void this.#thinkOn(text, signal);
      const replies = await asked;
      if (!signal.aborted) await this.#follow(replies, signal);
    } catch (error) {
      if (!signal.aborted) await this.#end(told(error, "That did not work."), signal, true);
    } finally {
      recording.cancel();
    }
  }

  /** The words stay on the screen for a moment, unless the answer is there first. */
  async #thinkOn(asked: string, signal: AbortSignal): Promise<void> {
    await passed(PREVIEW_MS, signal);
    if (signal.aborted) return;
    this.#sent = undefined;
    if (this.#state.at === "ready") this.#set({ at: "thinking", asked });
  }

  /** Time to take a spoken yes back, unless the owner is in a hurry. */
  async #aMoment(signal: AbortSignal): Promise<void> {
    await Promise.race([
      passed(PREVIEW_MS, signal),
      new Promise<void>((resolve) => {
        this.#sendNow = resolve;
      }),
    ]);
    if (!signal.aborted) this.#sendNow = undefined;
  }

  /** Returns what was said when it was no answer but something new. */
  async #answer(
    audio: File,
    { offer, replies }: { offer: Offer; replies: number[] },
    signal: AbortSignal,
  ): Promise<{ text: string; stop: boolean } | undefined> {
    const { outcome, text, replies: next } = await this.#parts.answer(audio, offer.token, signal);
    if (signal.aborted) return undefined;
    if (outcome === "other" || outcome === "stop") return { text, stop: outcome === "stop" };
    if (outcome === "late") {
      await this.#end(`That came too late. Nothing was approved. ${BY_CARD}`, signal);
    } else if (outcome === "again") await this.#askNext(replies, signal);
    else if (outcome === "no") {
      if (next.length > 0) await this.#follow(next, signal);
      else await this.#askNext(replies, signal);
    } else {
      const say = offer.say.join(" ");
      if (offer.tier !== "low") {
        this.#set({ at: "approved", say });
        await this.#aMoment(signal);
        if (signal.aborted) return undefined;
      }
      this.#set({ at: "doing", say });
      const after = await this.#parts.carryOut(offer.token);
      if (signal.aborted) return undefined;
      if (after.length > 0) await this.#follow(after, signal);
      else await this.#askNext(replies, signal);
    }
    return undefined;
  }

  /** Reads the next waiting action aloud and waits for the keys. The microphone is off meanwhile. */
  async #askNext(replies: number[], signal: AbortSignal, otherwise?: string): Promise<void> {
    const offer = await this.#parts.offer(replies);
    if (signal.aborted) return;
    if (!offer) return otherwise ? this.#end(otherwise, signal) : this.#goOn(signal);
    if (offer.click) return this.#end(BY_CARD, signal);
    const { say, answers, token } = offer;
    const open = this.#isOpen && !NEEDS_KEYS.has(offer.tier);
    const shown = { at: "asking" as const, say: say.join(" "), answers, ...(open && { open }) };
    this.#set({ ...shown, isRead: false });
    this.#asking = { offer, replies };
    const [messageId = 0] = replies;
    for (const piece of say.keys()) {
      const sound = await this.#parts.readBack({ messageId, token, piece }, signal);
      if (signal.aborted) return;
      const isHeard = await this.#parts.play(sound, signal, () => {});
      if (signal.aborted) return;
      if (!isHeard) {
        this.#asking = undefined;
        return this.#end(`This could not be read aloud. ${BY_CARD}`, signal);
      }
    }
    await this.#parts.readToEnd(token);
    if (signal.aborted) return;
    this.#set({ ...shown, isRead: true });
    if (open) {
      await passed(ECHO_MS, signal);
      if (!signal.aborted) await this.#listen(signal, { offer, replies }, true);
      return;
    }
    await passed(ANSWER_MS, signal);
    if (signal.aborted) return;
    this.#asking = undefined;
    await this.#end(`Nothing was approved. ${BY_CARD}`, signal);
  }

  async #follow(replies: number[], signal: AbortSignal): Promise<void> {
    const ears = new Interruptions(this.#parts, signal);
    let isSaid = false;
    let plain = false;
    try {
      // Grows while it is read: a bot may hand over to another.
      const all = [...replies];
      for (let at = 0; at < all.length; at++) {
        const messageId = all[at] as number;
        const ask = (sentence: number) => {
          const next = this.#parts.spoken({ messageId, sentence, plain }, signal);
          // It is asked for early, so it may fail before anybody waits for it.
          next.catch(() => {});
          return next;
        };
        let next = ask(0);
        for (let sentence = 1; ; sentence++) {
          // The owner may also speak while the next sentence is still being written.
          const piece = await Promise.race([next, ears.outcome]);
          if (signal.aborted) return;
          if (typeof piece === "string") return await this.#interrupted(piece, signal);
          if (!piece) break;
          isSaid = true;
          plain ||= !piece.sound;
          next = ask(sentence);
          const canInterrupt = piece.sound !== undefined && this.#parts.canInterrupt();
          this.#set({ at: "speaking", said: piece.text, canInterrupt });
          // The system's own voice cannot be taken out of what the microphone hears.
          if (piece.sound) ears.open();
          else ears.close();
          const outcome = await ears.during(piece);
          if (signal.aborted) return;
          if (outcome) return await this.#interrupted(outcome, signal);
        }
        if (at + 1 < all.length) continue;
        const more = this.#parts.handedOver(all.slice(-MAX_REPLIES), signal);
        // The answer was heard already, so a failure here only means that nothing more is read.
        const others = await Promise.race([more.catch(() => []), ears.outcome]);
        if (signal.aborted) return;
        if (typeof others === "string") return await this.#interrupted(others, signal);
        all.push(...others);
      }
      replies = all.slice(-MAX_REPLIES);
    } finally {
      ears.close();
    }
    await this.#askNext(replies, signal, isSaid ? undefined : "Look in the chat.");
  }

  async #interrupted(outcome: Outcome, signal: AbortSignal): Promise<void> {
    if (outcome === "stop") await this.stop();
    else await this.#end("The rest is in the chat.", signal);
  }
}

/** Tells when somebody begins and ends to speak into an open microphone, in a loud room too. */
class Ear {
  /** The last seconds. Between words even a fast speaker is as quiet as the room. */
  readonly #room: number[];
  #loud = 0;
  #quiet = 0;
  #frames = 0;
  hasHeard = false;

  /** `room` is what the turn before learnt about it, and goes on learning. */
  constructor(room: number[]) {
    this.#room = room;
  }

  /** Seconds without a word. */
  get waited(): number {
    return this.hasHeard ? 0 : this.#frames / 10;
  }

  /** Tenths of a second since the last loud one. */
  get quiet(): number {
    return this.#quiet;
  }

  hear(level: number): "nothing" | "speech" | "over" {
    this.#frames++;
    this.#room.push(level);
    if (this.#room.length > ROOM_FRAMES) this.#room.shift();
    // Somebody may speak from the first moment, and then that is not the room.
    const room = this.#room.length < KNOWN_FRAMES ? 0 : Math.min(...this.#room);
    const isLoud = level > Math.max(LOUD, room * ABOVE_ROOM);
    this.#loud = isLoud ? this.#loud + 1 : 0;
    this.#quiet = isLoud ? 0 : this.#quiet + 1;
    if (this.#loud >= VOICE_FRAMES) this.hasHeard = true;
    if (!this.hasHeard) return this.#loud > 0 ? "speech" : "nothing";
    return this.#quiet >= PAUSE_SECONDS * 10 ? "over" : "speech";
  }
}

type Outcome = "stop" | "cut";

/** Hears the owner speak over the bot. The speech pauses at once, and what was said decides the rest. */
class Interruptions {
  readonly #parts: TalkParts;
  readonly #signal: AbortSignal;
  #recording: Promise<Recording> | undefined;
  #playing: Playing | undefined;
  #saying = "";
  #loud = 0;
  #quiet = 0;
  #frames = 0;
  #isHeard = false;
  #decide: (outcome: Outcome) => void = () => {};
  /** Never comes when nobody interrupts. */
  readonly outcome = new Promise<Outcome>((resolve) => {
    this.#decide = resolve;
  });

  constructor(parts: TalkParts, signal: AbortSignal) {
    this.#parts = parts;
    this.#signal = signal;
    signal.addEventListener("abort", () => this.close(), { once: true });
  }

  open(): void {
    if (this.#recording || this.#signal.aborted || !this.#parts.canInterrupt()) return;
    this.#loud = this.#quiet = this.#frames = 0;
    this.#isHeard = false;
    const mine = this.#parts.record((level) => {
      if (this.#recording === mine) this.#hear(level, mine);
    });
    this.#recording = mine;
    // Without a microphone the keys still end the speech.
    mine.catch(() => {});
  }

  close(): void {
    const open = this.#recording;
    this.#recording = undefined;
    open?.then((recording) => recording.cancel()).catch(() => {});
  }

  /** Plays a piece, to its end or until the owner has said something over it. */
  async during(piece: { text: string; sound?: Blob }): Promise<Outcome | undefined> {
    this.#saying = piece.text;
    const mine = new AbortController();
    const signal = AbortSignal.any([mine.signal, this.#signal]);
    const played = this.#parts.play(piece, signal, (playing) => {
      this.#playing = playing;
      if (this.#isHeard) playing.pause();
    });
    try {
      const first = await Promise.race([this.outcome, played]);
      return typeof first === "string" ? first : undefined;
    } finally {
      mine.abort();
      this.#playing = undefined;
    }
  }

  #hear(level: number, open: Promise<Recording>): void {
    const isLoud = level > LOUD;
    if (!this.#isHeard) {
      this.#loud = isLoud ? this.#loud + 1 : 0;
      if (this.#loud < VOICE_FRAMES) {
        // Only the last moment is kept, so that the first word is whole.
        if (!isLoud) void open.then((recording) => recording.keepLast(0.5)).catch(() => {});
        return;
      }
      this.#isHeard = true;
      this.#playing?.pause();
      return;
    }
    this.#frames++;
    this.#quiet = isLoud ? 0 : this.#quiet + 1;
    if (this.#quiet < QUIET_FRAMES && this.#frames < INTERRUPTION_FRAMES) return;
    this.#recording = undefined;
    void this.#understand(open);
  }

  async #understand(open: Promise<Recording>): Promise<void> {
    const heard = await open
      .then((recording) => this.#parts.hear(recording.finish(), this.#saying, this.#signal))
      // No words in it: a cough, or a door.
      .catch(() => ({ text: "", stop: false }));
    if (this.#signal.aborted) return;
    if (heard.stop) return this.#decide("stop");
    if (heard.text) return this.#decide("cut");
    this.#isHeard = false;
    this.#playing?.resume();
    this.open();
  }
}

const told = (error: unknown, otherwise: string) =>
  error instanceof TalkError ? error.message : otherwise;

/** Its message is written for the owner. */
export class TalkError extends Error {}

function passed(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

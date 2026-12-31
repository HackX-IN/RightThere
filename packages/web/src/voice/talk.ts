import type { Recording } from "./recorder.ts";

export type TalkState =
  | { at: "idle" }
  | { at: "listening"; levels: number[] }
  | { at: "writing" }
  /** What was heard, shortly before it is sent. */
  | { at: "ready"; text: string }
  | { at: "thinking"; asked: string }
  | { at: "speaking"; said: string; canInterrupt: boolean }
  /** The last word on this turn. It goes away by itself. */
  | { at: "over"; text: string; problem?: boolean };

/** A sound that is playing. */
export interface Playing {
  pause: () => void;
  resume: () => void;
}

export interface TalkParts {
  record: (heard: (level: number) => void) => Promise<Recording>;
  /** `over` is what the bot was saying meanwhile, so that its own words are not taken for the owner's. */
  hear: (
    audio: File,
    over: string,
    signal: AbortSignal,
  ) => Promise<{ text: string; stop: boolean }>;
  /** Sends the words, and gives the replies to follow. */
  ask: (text: string) => Promise<number[]>;
  /** Ends the task, not only the speech. */
  stopTask: () => Promise<unknown>;
  spoken: (
    place: { messageId: number; sentence: number; plain: boolean },
    signal: AbortSignal,
  ) => Promise<{ text: string; sound?: Blob } | null>;
  /** Plays to the end. Without `sound` a voice of the system says the text. */
  play: (
    piece: { text: string; sound?: Blob },
    signal: AbortSignal,
    started: (playing: Playing) => void,
  ) => Promise<void>;
  /** Whether the microphone listens while the bot speaks. */
  canInterrupt: () => boolean;
}

const BARS = 32;
/** Time to read what was heard and to cancel it. */
const PREVIEW_MS = 2_500;
const FAREWELL_MS = 3_500;
/** Shorter than this is a slip of the finger. */
const SHORTEST = 0.4;
/** The microphone never stays open by accident, for example when the release of the key was missed. */
const LONGEST = 90;
const SILENT_SECONDS = 6;
/** Of the loudness that the recorder reports each tenth of a second. */
const LOUD = 0.14;
const VOICE_FRAMES = 2;
const QUIET_FRAMES = 7;
const INTERRUPTION_FRAMES = 60;

const HOLD = "Hold the keys while you speak.";

/**
 * One owner talking with one chat: hold, speak, let go, see it, hear the answer. The microphone's sound
 * goes to our own server in memory and is never kept. Nothing said here approves anything.
 */
export class Talk {
  readonly #parts: TalkParts;
  readonly #listeners = new Set<() => void>();
  #state: TalkState = { at: "idle" };
  /** Ends whatever goes on: a recording, a sending that did not happen yet, or the speech. */
  #turn = new AbortController();
  #release: (() => void) | undefined;
  #sendNow: (() => void) | undefined;

  constructor(parts: TalkParts) {
    this.#parts = parts;
  }

  state = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  /** The keys went down. While it listens, a second press does what letting go does. */
  press(): void {
    if (this.#state.at === "listening") this.release();
    else void this.#listen(this.#begin());
  }

  release(): void {
    this.#release?.();
  }

  sendNow(): void {
    this.#sendNow?.();
  }

  /** Says something instead of listening. */
  tell(text: string): void {
    void this.#end(text, this.#begin(), true);
  }

  /** Nothing more is recorded, sent or spoken. A task that already began goes on. */
  cancel(): void {
    this.#begin();
    this.#set({ at: "idle" });
  }

  async stop(): Promise<void> {
    const signal = this.#begin();
    try {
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
    return this.#turn.signal;
  }

  #set(state: TalkState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  async #end(text: string, signal: AbortSignal, problem = false): Promise<void> {
    this.#set({ at: "over", text, ...(problem && { problem }) });
    await passed(FAREWELL_MS, signal);
    if (!signal.aborted) this.#set({ at: "idle" });
  }

  async #listen(signal: AbortSignal): Promise<void> {
    this.#set({ at: "listening", levels: [] });
    const over = new Promise<void>((resolve) => {
      this.#release = resolve;
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
    let recording: Recording | undefined;
    let heardAt = 0;
    try {
      recording = await this.#parts.record((level) => {
        if (signal.aborted || this.#state.at !== "listening") return;
        this.#set({ at: "listening", levels: [...this.#state.levels.slice(1 - BARS), level] });
        const seconds = recording?.seconds() ?? 0;
        if (level > LOUD) heardAt = seconds;
        if (seconds >= LONGEST || seconds - heardAt >= SILENT_SECONDS) this.#release?.();
      });
    } catch {
      if (signal.aborted) return;
      return this.#end(
        "RightThere may not use the microphone. Allow it, then try again.",
        signal,
        true,
      );
    }
    try {
      await over;
      if (signal.aborted) return;
      this.#release = undefined;
      if (recording.seconds() < SHORTEST) return await this.#end(HOLD, signal);
      const audio = recording.finish();
      this.#set({ at: "writing" });
      const { text, stop } = await this.#parts.hear(audio, "", signal);
      if (signal.aborted) return;
      if (stop) return void this.stop();
      this.#set({ at: "ready", text });
      await Promise.race([
        passed(PREVIEW_MS, signal),
        new Promise<void>((resolve) => {
          this.#sendNow = resolve;
        }),
      ]);
      if (signal.aborted) return;
      this.#sendNow = undefined;
      this.#set({ at: "thinking", asked: text });
      const replies = await this.#parts.ask(text);
      if (!signal.aborted) await this.#follow(replies, signal);
    } catch (error) {
      if (!signal.aborted) await this.#end(told(error, "That did not work."), signal, true);
    } finally {
      recording.cancel();
    }
  }

  async #follow(replies: number[], signal: AbortSignal): Promise<void> {
    const ears = new Interruptions(this.#parts, signal);
    let isSaid = false;
    let plain = false;
    try {
      for (const messageId of replies) {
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
      }
    } finally {
      ears.close();
    }
    if (isSaid) this.#set({ at: "idle" });
    else await this.#end("Look in the chat.", signal);
  }

  async #interrupted(outcome: Outcome, signal: AbortSignal): Promise<void> {
    if (outcome === "stop") await this.stop();
    else await this.#end("The rest is in the chat.", signal);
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
      return (await Promise.race([this.outcome, played])) ?? undefined;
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

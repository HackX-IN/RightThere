import { HEARING_RATE } from "./ears.ts";

const FRAME = HEARING_RATE / 50;
const MIN_LEVEL = 0.008;
const START_FRAMES = 8;
const END_FRAMES = 35;
const LEAD_FRAMES = 18;
const MAX_FRAMES = 50 * 28;

/** Cuts a stream of sound into the parts where somebody speaks, by loudness against the room. */
export class Segmenter {
  readonly #onStart: () => void;
  readonly #onEnd: (samples: Float32Array) => void;
  #rest = new Float32Array(0);
  #frames: Float32Array[] = [];
  #room = 0.004;
  #loud = 0;
  #quiet = 0;
  #speaking = false;

  constructor(onStart: () => void, onEnd: (samples: Float32Array) => void) {
    this.#onStart = onStart;
    this.#onEnd = onEnd;
  }

  push(samples: Float32Array): void {
    const all = new Float32Array(this.#rest.length + samples.length);
    all.set(this.#rest);
    all.set(samples, this.#rest.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.#frame(all.slice(at, at + FRAME));
    this.#rest = all.slice(at);
  }

  /** Hands over what was said so far, when a call ends in the middle of a word. */
  end(): void {
    if (this.#speaking) this.#cut();
  }

  #frame(frame: Float32Array): void {
    const level = Math.sqrt(frame.reduce((sum, sample) => sum + sample * sample, 0) / FRAME);
    const loud = level > Math.max(MIN_LEVEL, this.#room * 3);
    this.#frames.push(frame);
    if (!this.#speaking) {
      // Falls fast and rises slowly, so that a fan is learned but a voice is not.
      this.#room += (level - this.#room) * (level < this.#room ? 0.2 : 0.01);
      this.#loud = loud ? this.#loud + 1 : Math.max(0, this.#loud - 1);
      if (this.#loud >= START_FRAMES) {
        this.#speaking = true;
        this.#quiet = 0;
        this.#onStart();
      } else if (this.#frames.length > LEAD_FRAMES + this.#loud) this.#frames.shift();
      return;
    }
    this.#quiet = loud ? 0 : this.#quiet + 1;
    if (this.#quiet >= END_FRAMES || this.#frames.length >= MAX_FRAMES) this.#cut();
  }

  #cut(): void {
    const samples = new Float32Array(this.#frames.length * FRAME);
    for (const [index, frame] of this.#frames.entries()) samples.set(frame, index * FRAME);
    this.#frames = [];
    this.#loud = 0;
    this.#speaking = false;
    this.#onEnd(samples);
  }
}

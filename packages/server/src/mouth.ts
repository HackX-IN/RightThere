import { join } from "node:path";
import { type ModelFile, ModelFiles } from "./model-files.ts";
import { pronounce } from "./pronounce.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Pace, Sound } from "./voices.ts";

const IDLE_MS = 10 * 60_000;
/** More steps sound clearer and take longer to make, and somebody is waiting to hear it. */
const STEPS = 10;
/** On a slow computer. It sounds a little rougher and takes half the time. */
const FEWER_STEPS = 5;
/** 1 is the pace of the recordings. People who talk with each other take more time. */
const SPEED = 1.04;
const RELAXED_SPEED = 0.94;
/** Making a sentence may take this share of the time it lasts, so that no gap is heard. */
const IN_TIME = 0.8;
const SOURCE =
  "https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4";

/**
 * Supertonic 3 by Supertone, under the OpenRAIL-M licence, converted for sherpa-onnx. It reads text
 * as written, so names need no word list. The first voice is the default. A bot stores the id.
 */
export const LOCAL_VOICES = [
  { id: "female-1", name: "Maya (female)", speaker: 1 },
  { id: "female-2", name: "Nila (female)", speaker: 2 },
  { id: "female-3", name: "Asha (female)", speaker: 0 },
  { id: "female-4", name: "Zara (female)", speaker: 3 },
  { id: "female-5", name: "Leela (female)", speaker: 4 },
  { id: "male-1", name: "Vikram (male)", speaker: 8 },
  { id: "male-2", name: "Kabir (male)", speaker: 6 },
  { id: "male-3", name: "Arjun (male)", speaker: 5 },
  { id: "male-4", name: "Rohan (male)", speaker: 7 },
  { id: "male-5", name: "Omar (male)", speaker: 9 },
] as const;

const FILES: ModelFile[] = (
  [
    [
      "duration_predictor.int8.onnx",
      3_700_147,
      "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
    ],
    [
      "text_encoder.int8.onnx",
      36_416_150,
      "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
    ],
    [
      "vector_estimator.int8.onnx",
      78_400_833,
      "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd",
    ],
    [
      "vocoder.int8.onnx",
      25_991_073,
      "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152",
    ],
    ["tts.json", 8253, "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09"],
    [
      "unicode_indexer.bin",
      262_144,
      "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30",
    ],
    ["voice.bin", 517_168, "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8"],
  ] as const
).map(([name, size, sha256]) => ({ name, size, sha256, url: `${SOURCE}/${name}` }));

export interface Engine {
  generateAsync(request: {
    text: string;
    enableExternalBuffer: boolean;
    generationConfig: object;
  }): Promise<{ samples: Float32Array; sampleRate: number }>;
}

async function loadEngine(dir: string): Promise<Engine> {
  const { default: sherpa } = await import("sherpa-onnx-node");
  const file = (name: string) => join(dir, name);
  return sherpa.OfflineTts.createAsync({
    model: {
      supertonic: {
        durationPredictor: file("duration_predictor.int8.onnx"),
        textEncoder: file("text_encoder.int8.onnx"),
        vectorEstimator: file("vector_estimator.int8.onnx"),
        vocoder: file("vocoder.int8.onnx"),
        ttsJson: file("tts.json"),
        unicodeIndexer: file("unicode_indexer.bin"),
        voiceStyle: file("voice.bin"),
      },
      numThreads: 4,
      provider: "cpu",
    },
    maxNumSentences: 1,
  });
}

/** Speaks English and Hindi on this computer. The words never leave it. */
export class Mouth {
  readonly #files: ModelFiles;
  readonly #load: typeof loadEngine;
  #engine: Promise<Engine> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #idle: NodeJS.Timeout | undefined;
  #steps = STEPS;
  /** Seconds to make one second of speech, the last time. */
  #pace = 0;

  constructor(dir: string, changed: () => void = () => {}, load: typeof loadEngine = loadEngine) {
    this.#files = new ModelFiles(dir, FILES, changed);
    this.#load = load;
  }

  ready(): boolean {
    return this.#files.ready();
  }

  state() {
    return {
      ...this.#files.state(),
      voices: LOCAL_VOICES.map(({ id, name }) => ({ id, name })),
    };
  }

  download(): Promise<void> {
    return this.#files.download();
  }

  stopDownload(): void {
    this.#files.stopDownload();
  }

  /** False when even the quick way takes longer than hearing it. */
  keepsUp(): boolean {
    return this.#steps === STEPS || this.#pace < 1;
  }

  /** Loads the voice for an answer that comes soon. */
  warm(): void {
    if (!this.ready()) return;
    this.#engine ??= this.#load(this.#files.dir);
    // `speak` says what went wrong.
    this.#engine.catch(() => {});
    this.#restWhenIdle();
  }

  /**
   * A name that is not one of ours, such as a system voice chosen long ago, means the default. In a
   * "hurry" it takes the fewer steps, for the first words of an answer.
   */
  speak(name: string, text: string, signal?: AbortSignal, pace?: Pace): Promise<Sound> {
    if (!this.ready()) {
      return Promise.reject(
        new NotStartedError("The voice on this computer is not installed yet."),
      );
    }
    const { speaker } = LOCAL_VOICES.find((voice) => voice.id === name) ?? LOCAL_VOICES[0];
    if (/\p{Script=Tamil}/u.test(text)) {
      return Promise.reject(new NotStartedError("The voice on this computer cannot speak Tamil."));
    }
    const run = this.#queue.then(async () => {
      signal?.throwIfAborted();
      try {
        return await this.#say(speaker, text, pace);
      } catch (error) {
        // The message can hold a path with the owner's name, so only the code is written down.
        const code = (error as NodeJS.ErrnoException)?.code ?? "unknown";
        console.error(`The local voice failed: ${code}`);
        this.#engine = undefined;
        this.#files.report("The voice could not start on this computer.");
        throw new NotStartedError("The voice could not start on this computer.");
      }
    });
    this.#queue = run.catch(() => {});
    this.#restWhenIdle();
    return run;
  }

  #restWhenIdle(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      this.#engine = undefined;
      // Something else may have kept the computer busy.
      this.#steps = STEPS;
    }, IDLE_MS);
    this.#idle.unref();
  }

  async #say(speaker: number, text: string, pace?: Pace): Promise<Sound> {
    this.#engine ??= this.#load(this.#files.dir);
    const engine = await this.#engine;
    const lang = /\p{Script=Devanagari}/u.test(text) ? "hi" : "en";
    const numSteps = pace === "hurry" ? FEWER_STEPS : this.#steps;
    const began = performance.now();
    const { samples, sampleRate } = await engine.generateAsync({
      text: lang === "en" ? pronounce(text) : text,
      // Electron refuses memory that the engine owns.
      enableExternalBuffer: false,
      generationConfig: {
        sid: speaker,
        speed: pace === "relaxed" ? RELAXED_SPEED : SPEED,
        numSteps,
        extra: { lang },
      },
    });
    if (numSteps === this.#steps) {
      this.#pace =
        ((performance.now() - began) / 1000) * (sampleRate / Math.max(samples.length, 1));
      if (this.#pace > IN_TIME) this.#steps = FEWER_STEPS;
    }
    const pcm = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i] as number));
      pcm.writeInt16LE(Math.round(sample * 32_767), i * 2);
    }
    this.#files.report("");
    return { pcm, rate: sampleRate };
  }
}

import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { NotStartedError } from "./tool-source.ts";

export const HEARING_RATE = 16_000;
const IDLE_MS = 10 * 60_000;
const DOWNLOAD_MS = 60 * 60_000;

/**
 * Parakeet TDT 0.6B v3 by NVIDIA, CC BY 4.0, converted for sherpa-onnx. The commit and the checksums
 * are fixed, so nobody can swap a file later.
 */
const SOURCE =
  "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0";
const FILES = [
  ["tokens.txt", 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"],
  [
    "joiner.int8.onnx",
    6_355_277,
    "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
  ],
  [
    "decoder.int8.onnx",
    11_845_274,
    "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
  ],
  [
    "encoder.int8.onnx",
    653_312_901,
    "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f",
  ],
] as const;
const TOTAL = FILES.reduce((sum, [, size]) => sum + size, 0);

export interface Hearing {
  ready(): boolean;
  /** Samples from -1 to 1 at `HEARING_RATE`. Empty when nobody said a word. */
  transcribe(samples: Float32Array): Promise<string>;
}

interface Recognizer {
  createStream(): { acceptWaveform(audio: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: object): Promise<{ text: string }>;
}

/** A file of the wrong size was cut short, so it counts as missing and is fetched again. */
const isWhole = (path: string, size: number) =>
  statSync(path, { throwIfNoEntry: false })?.size === size;

/** Turns speech into text on this computer. What is heard never leaves it. */
export class Ears implements Hearing {
  readonly #dir: string;
  readonly #changed: () => void;
  #recognizer: Promise<Recognizer> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #idle: NodeJS.Timeout | undefined;
  #download: AbortController | undefined;
  #done = 0;
  #problem = "";

  constructor(dir: string, changed: () => void = () => {}) {
    this.#dir = dir;
    this.#changed = changed;
  }

  ready(): boolean {
    return FILES.every(([name, size]) => isWhole(join(this.#dir, name), size));
  }

  state() {
    return {
      ready: this.ready(),
      loading: Boolean(this.#download),
      done: this.#done,
      total: TOTAL,
      problem: this.#problem,
    };
  }

  /** Fetches the files. Only the owner starts this. */
  async download(): Promise<void> {
    if (this.#download || this.ready()) return;
    const stop = new AbortController();
    this.#download = stop;
    this.#problem = "";
    this.#done = 0;
    this.#changed();
    try {
      await mkdir(this.#dir, { recursive: true });
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(DOWNLOAD_MS)]);
      for (const file of FILES) await this.#fetch(file, signal);
    } catch {
      this.#problem = stop.signal.aborted ? "" : "The download did not finish. Try again.";
    } finally {
      this.#download = undefined;
      this.#changed();
    }
  }

  stopDownload(): void {
    this.#download?.abort();
  }

  async transcribe(samples: Float32Array): Promise<string> {
    if (!this.ready()) throw new NotStartedError("The speech model is not installed yet.");
    const run = this.#queue.then(async () => {
      this.#recognizer ??= this.#load();
      const recognizer = await this.#recognizer.catch((error: unknown) => {
        // The message can hold a path with the owner's name, so only the code is written down.
        const code = (error as NodeJS.ErrnoException)?.code ?? "unknown";
        console.error(`The speech model could not start: ${code}`);
        this.#problem = "The speech model could not start on this computer.";
        this.#changed();
        throw new NotStartedError(this.#problem);
      });
      this.#problem = "";
      const stream = recognizer.createStream();
      stream.acceptWaveform({ samples, sampleRate: HEARING_RATE });
      return (await recognizer.decodeAsync(stream)).text.trim();
    });
    this.#queue = run.catch(() => {
      this.#recognizer = undefined;
    });
    clearTimeout(this.#idle);
    // The model takes about a gigabyte of memory, so it goes when nobody talks.
    this.#idle = setTimeout(() => {
      this.#recognizer = undefined;
    }, IDLE_MS);
    this.#idle.unref();
    return run;
  }

  async #load(): Promise<Recognizer> {
    const { default: sherpa } = await import("sherpa-onnx-node");
    const file = (name: string) => join(this.#dir, name);
    return sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: HEARING_RATE, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: file("encoder.int8.onnx"),
          decoder: file("decoder.int8.onnx"),
          joiner: file("joiner.int8.onnx"),
        },
        tokens: file("tokens.txt"),
        modelType: "nemo_transducer",
        numThreads: 4,
        provider: "cpu",
      },
    });
  }

  async #fetch([name, size, checksum]: (typeof FILES)[number], signal: AbortSignal) {
    const target = join(this.#dir, name);
    if (isWhole(target, size)) {
      this.#done += size;
      return;
    }
    const partial = `${target}.part`;
    const response = await fetch(`${SOURCE}/${name}`, { signal });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const hash = createHash("sha256");
    const output = await open(partial, "w");
    let written = 0;
    let shown = Date.now();
    try {
      for await (const chunk of response.body) {
        written += chunk.length;
        if (written > size) throw new Error("The file is too long.");
        hash.update(chunk);
        await output.write(chunk);
        this.#done += chunk.length;
        if (Date.now() - shown > 700) {
          shown = Date.now();
          this.#changed();
        }
      }
      // Without this, a power cut after the rename can leave a file with holes in it.
      await output.sync();
    } finally {
      await output.close();
    }
    if (hash.digest("hex") !== checksum) {
      await rm(partial, { force: true });
      throw new Error("The file is not the expected one.");
    }
    await rename(partial, target);
  }
}

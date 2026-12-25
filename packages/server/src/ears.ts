import { join } from "node:path";
import { type ModelFile, ModelFiles } from "./model-files.ts";
import { NotStartedError } from "./tool-source.ts";

export const HEARING_RATE = 16_000;
const IDLE_MS = 10 * 60_000;

/**
 * Parakeet TDT 0.6B v3 by NVIDIA, CC BY 4.0, converted for sherpa-onnx. The commit and the checksums
 * are fixed, so nobody can swap a file later.
 */
const SOURCE =
  "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0";
const FILES: ModelFile[] = [
  {
    name: "tokens.txt",
    size: 93_939,
    sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    url: `${SOURCE}/tokens.txt`,
  },
  {
    name: "joiner.int8.onnx",
    size: 6_355_277,
    sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
    url: `${SOURCE}/joiner.int8.onnx`,
  },
  {
    name: "decoder.int8.onnx",
    size: 11_845_274,
    sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
    url: `${SOURCE}/decoder.int8.onnx`,
  },
  {
    name: "encoder.int8.onnx",
    size: 653_312_901,
    sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f",
    url: `${SOURCE}/encoder.int8.onnx`,
  },
];

export interface Hearing {
  ready(): boolean;
  /** Samples from -1 to 1 at `HEARING_RATE`. Empty when nobody said a word. */
  transcribe(samples: Float32Array): Promise<string>;
}

interface Recognizer {
  createStream(): { acceptWaveform(audio: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: object): Promise<{ text: string }>;
}

/** Turns speech into text on this computer. What is heard never leaves it. */
export class Ears implements Hearing {
  readonly #files: ModelFiles;
  #recognizer: Promise<Recognizer> | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #idle: NodeJS.Timeout | undefined;

  constructor(dir: string, changed: () => void = () => {}) {
    this.#files = new ModelFiles(dir, FILES, changed);
  }

  ready(): boolean {
    return this.#files.ready();
  }

  state() {
    return this.#files.state();
  }

  download(): Promise<void> {
    return this.#files.download();
  }

  stopDownload(): void {
    this.#files.stopDownload();
  }

  async transcribe(samples: Float32Array): Promise<string> {
    if (!this.ready()) throw new NotStartedError("The speech model is not installed yet.");
    const run = this.#queue.then(async () => {
      this.#recognizer ??= this.#load();
      const recognizer = await this.#recognizer.catch((error: unknown) => {
        // The message can hold a path with the owner's name, so only the code is written down.
        const code = (error as NodeJS.ErrnoException)?.code ?? "unknown";
        console.error(`The speech model could not start: ${code}`);
        const problem = "The speech model could not start on this computer.";
        this.#files.report(problem);
        throw new NotStartedError(problem);
      });
      this.#files.report("");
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
    const file = (name: string) => join(this.#files.dir, name);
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
}

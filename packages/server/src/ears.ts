import { join } from "node:path";
import { type ModelFile, ModelFiles } from "./model-files.ts";
import { NotStartedError } from "./tool-source.ts";

export const HEARING_RATE = 16_000;
const IDLE_MS = 10 * 60_000;

const PARAKEET =
  "https://huggingface.co/punitd/sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8/resolve/66a4fa70643dc7ce25c9b38b2f87e1b35ddad33d";
const DOLPHIN =
  "https://huggingface.co/csukuangfj/sherpa-onnx-dolphin-base-ctc-multi-lang-int8-2025-04-02/resolve/1f3a53d0ecf658f8b0974e2cfde368eee40732fa";

/**
 * Two small models: Parakeet TDT 110M by NVIDIA (CC BY 4.0) for English, and Dolphin base by
 * DataoceanAI (Apache-2.0) for Hindi and Tamil, both converted for sherpa-onnx. The commits and the
 * checksums are fixed, so nobody can swap a file later, whoever hosts it.
 */
const FILES: ModelFile[] = (
  [
    [
      PARAKEET,
      "encoder.int8.onnx",
      131_113_202,
      "0f35509ddeb9b39002fb077d979a9fe74f06eb0bc4dd5c34f512f82e5111d657",
    ],
    [
      PARAKEET,
      "decoder.int8.onnx",
      3_955_863,
      "f7c331c5504c2e593c76ed22b728e3f554af6c4a383dde862e719ced08b1da19",
    ],
    [
      PARAKEET,
      "joiner.int8.onnx",
      1_411_403,
      "bf7dff69e9f2cdbe9943d70da358f38b361c115ba0105bae7e908e0d6ec782f6",
    ],
    [
      PARAKEET,
      "tokens.txt",
      9953,
      "450e56bd2f036fe5b6aa821865838cc5aa9d8b0106134ce9a9ba0664abe6cd10",
    ],
    [
      DOLPHIN,
      "model.int8.onnx",
      103_729_802,
      "a3aa46c97f3f60f135ff949793cb05fabe7a0b3c484dc2e3cc699d354ee11b76",
    ],
    [
      DOLPHIN,
      "tokens.txt",
      504_662,
      "c3788261a51df1899ea4b210b552cd42139204de72c0ad60f6cebb199078872e",
      "indic-tokens.txt",
    ],
  ] as const
).map(([source, remote, size, sha256, name]) => ({
  name: name ?? remote,
  size,
  sha256,
  url: `${source}/${remote}`,
}));

/**
 * The Indian model writes its own script for Hindi and Tamil and next to nothing for English, so
 * the script of what it wrote says which of the two to believe. Spoken Hindi and Urdu are the same
 * to it, so it now and then writes Hindi in Urdu letters.
 */
export function isIndian(text: string): boolean {
  const own = text.match(/[\p{Script=Devanagari}\p{Script=Tamil}\p{Script=Arabic}]/gu)?.length ?? 0;
  return own >= 2 && own * 2 >= text.replace(/\s/g, "").length;
}

/** What a model wrote, and for each part of it the logarithm of how likely it was. */
interface Written {
  text: string;
  ys_log_probs?: number[];
}

/**
 * Measured with made voices: the English model gave English -0.13 or more on average, and wrote Hindi
 * as English nonsense at -0.34 or less.
 */
const SURE = -0.2;

/**
 * The Indian model now and then writes clear English in Arabic letters, so its script counts only when
 * the English model is not sure. The one word that English missed, such as a short "stop", is kept.
 */
export function believed(english: Written, indian: Written): string {
  const [own, other] = [english.text.trim(), indian.text.trim()];
  const scores = english.ys_log_probs ?? [];
  const sure = scores.reduce((sum, one) => sum + one, 0) / scores.length > SURE;
  if (isIndian(other)) return sure && /\p{L}\s+\p{L}/u.test(own) ? own : other;
  return own || (/\p{L}{2}/u.test(other) ? other : "");
}

export interface Hearing {
  ready(): boolean;
  /** Samples from -1 to 1 at `HEARING_RATE`. Empty when nobody said a word. */
  transcribe(samples: Float32Array): Promise<string>;
}

interface Recognizer {
  createStream(): { acceptWaveform(audio: { samples: Float32Array; sampleRate: number }): void };
  decodeAsync(stream: object): Promise<Written>;
}

/** Turns speech into text on this computer. What is heard never leaves it. */
export class Ears implements Hearing {
  readonly #files: ModelFiles;
  #recognizer: Promise<[Recognizer, Recognizer]> | undefined;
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

  /** Loads the models for words that are being spoken now, so that they are not waited for. */
  warm(): void {
    if (!this.ready()) return;
    this.#recognizer ??= this.#load();
    // `transcribe` says what went wrong.
    this.#recognizer.catch(() => {});
    this.#restWhenIdle();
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
      const [english, indian] = recognizer;
      const read = async (model: Recognizer) => {
        const stream = model.createStream();
        stream.acceptWaveform({ samples, sampleRate: HEARING_RATE });
        return model.decodeAsync(stream);
      };
      return believed(...(await Promise.all([read(english), read(indian)])));
    });
    this.#queue = run.catch(() => {
      this.#recognizer = undefined;
    });
    this.#restWhenIdle();
    return run;
  }

  /** The models take hundreds of megabytes of memory, so they go when nobody talks. */
  #restWhenIdle(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      this.#recognizer = undefined;
    }, IDLE_MS);
    this.#idle.unref();
  }

  async #load(): Promise<[Recognizer, Recognizer]> {
    const { default: sherpa } = await import("sherpa-onnx-node");
    const file = (name: string) => join(this.#files.dir, name);
    const load = (modelConfig: object): Promise<Recognizer> =>
      sherpa.OfflineRecognizer.createAsync({
        featConfig: { sampleRate: HEARING_RATE, featureDim: 80 },
        modelConfig: { ...modelConfig, numThreads: 4, provider: "cpu" },
      });
    return Promise.all([
      load({
        transducer: {
          encoder: file("encoder.int8.onnx"),
          decoder: file("decoder.int8.onnx"),
          joiner: file("joiner.int8.onnx"),
        },
        tokens: file("tokens.txt"),
        modelType: "nemo_transducer",
      }),
      load({ dolphin: { model: file("model.int8.onnx") }, tokens: file("indic-tokens.txt") }),
    ]);
  }
}

import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ModelFile, ModelFiles } from "./model-files.ts";
import { pronounce } from "./pronounce.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Sound } from "./voices.ts";

const IDLE_MS = 10 * 60_000;
const MAX_OWN_WORDS = 300;
const hub = (voice: string, commit: string) =>
  `https://huggingface.co/csukuangfj/vits-piper-en_US-${voice}-medium/resolve/${commit}`;

/**
 * Piper voices, converted for sherpa-onnx. Trained on public domain speech (LJSpeech, LibriVox).
 * The first one is the default.
 */
export const LOCAL_VOICES = [
  {
    id: "ljspeech",
    name: "Clear (female)",
    commit: "34f390d13b9edbaa30c339127de0f9c4c5948c90",
    sha256: "8ceba58a4b540d4e7e7e24ad079cf0d92762a4fd334e059f12940787c6c37b3d",
  },
  {
    id: "norman",
    name: "Calm (male)",
    commit: "96632d35050997005e69857cbdf5352ed329bb45",
    sha256: "fa06b6b8b280e176b17f8424e05ca12d0223eeac9a31c87230937fe7120fbe2a",
  },
] as const;

const FILES: ModelFile[] = [
  ...LOCAL_VOICES.map(({ id, commit, sha256 }) => ({
    name: `${id}.onnx`,
    size: 63_531_507,
    sha256,
    url: `${hub(id, commit)}/en_US-${id}-medium.onnx`,
  })),
  {
    name: "tokens.txt",
    size: 940,
    sha256: "ef3a7e4a8d1af0c9d4dc45aaae1a6242ebe24a7ed6f3d025a49eb29682784c6d",
    url: `${hub("ljspeech", LOCAL_VOICES[0].commit)}/tokens.txt`,
  },
  {
    // A release file can be replaced. Then the checksum fails and nothing is installed.
    name: "lexicon-en-us.txt",
    size: 6_305_773,
    sha256: "8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a",
    url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/lexicon-en-us.txt",
  },
];

export interface Engine {
  generateAsync(request: {
    text: string;
    enableExternalBuffer: boolean;
    generationConfig: object;
  }): Promise<{ samples: Float32Array; sampleRate: number }>;
}

async function loadEngine(dir: string, voice: string, lexicon: string): Promise<Engine> {
  const { default: sherpa } = await import("sherpa-onnx-node");
  return sherpa.OfflineTts.createAsync({
    model: {
      vits: {
        model: join(dir, `${voice}.onnx`),
        tokens: join(dir, "tokens.txt"),
        lexicon,
      },
      numThreads: 4,
      provider: "cpu",
    },
    maxNumSentences: 1,
  });
}

/** Speaks English on this computer. The words never leave it. */
export class Mouth {
  readonly #files: ModelFiles;
  readonly #load: typeof loadEngine;
  #engine: { voice: string; loaded: Promise<Engine> } | undefined;
  #list: Promise<{ text: string; words: Set<string> }> | undefined;
  /** Names and other words the list lacks, with their guessed sounds. In memory only. */
  readonly #own = new Map<string, string>();
  #queue: Promise<unknown> = Promise.resolve();
  #idle: NodeJS.Timeout | undefined;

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

  /** A name that is not one of ours, such as a system voice chosen long ago, means the default. */
  speak(name: string, text: string, signal?: AbortSignal): Promise<Sound> {
    if (!this.ready()) {
      return Promise.reject(
        new NotStartedError("The voice on this computer is not installed yet."),
      );
    }
    const { id } = LOCAL_VOICES.find((voice) => voice.id === name) ?? LOCAL_VOICES[0];
    const run = this.#queue.then(async () => {
      signal?.throwIfAborted();
      try {
        return await this.#say(id, text);
      } catch (error) {
        // The message can hold a path with the owner's name, so only the code is written down.
        const code = (error as NodeJS.ErrnoException)?.code ?? "unknown";
        console.error(`The local voice failed: ${code}`);
        this.#engine = undefined;
        this.#list = undefined;
        this.#files.report("The voice could not start on this computer.");
        throw new NotStartedError("The voice could not start on this computer.");
      }
    });
    this.#queue = run.catch(() => {});
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      this.#engine = undefined;
      this.#list = undefined;
    }, IDLE_MS);
    this.#idle.unref();
    return run;
  }

  /** The engine takes one list file, so our words are put in front of a passing copy of it. */
  async #start(voice: string, list: string): Promise<Engine> {
    const shipped = join(this.#files.dir, "lexicon-en-us.txt");
    if (this.#own.size === 0) return this.#load(this.#files.dir, voice, shipped);
    const own = join(this.#files.dir, "own-words.txt");
    const lines = [...this.#own].map(([word, sounds]) => `${word} || ${[...sounds].join(" ")}\n`);
    await writeFile(own, lines.join("") + list, { mode: 0o600 });
    try {
      return await this.#load(this.#files.dir, voice, own);
    } finally {
      // It holds names from the owner's chats, so it does not stay.
      await rm(own, { force: true });
    }
  }

  async #say(voice: string, text: string): Promise<Sound> {
    this.#list ??= readFile(join(this.#files.dir, "lexicon-en-us.txt"), "utf8").then((list) => ({
      text: list,
      // Other lines give phrases, "w1 w2 || sounds", whose words may be unknown on their own.
      words: new Set(Array.from(list.matchAll(/^(\S+) \|\| /gm), ([, word]) => word as string)),
    }));
    const list = await this.#list;
    let learned = false;
    const said = pronounce(
      text,
      (word) => list.words.has(word) || this.#own.has(word),
      (word, sounds) => {
        if (this.#own.size >= MAX_OWN_WORDS) this.#own.clear();
        this.#own.set(word, sounds);
        learned = true;
      },
    );
    // The engine reads its list once, so a new name means loading it again, which takes seconds.
    if (learned || this.#engine?.voice !== voice) {
      this.#engine = { voice, loaded: this.#start(voice, list.text) };
    }
    const engine = await this.#engine.loaded;
    const { samples, sampleRate } = await engine.generateAsync({
      text: said,
      // Electron refuses memory that the engine owns.
      enableExternalBuffer: false,
      generationConfig: { sid: 0, speed: 1 },
    });
    const pcm = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i] as number));
      pcm.writeInt16LE(Math.round(sample * 32_767), i * 2);
    }
    this.#files.report("");
    return { pcm, rate: sampleRate };
  }
}

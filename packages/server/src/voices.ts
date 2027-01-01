import { z } from "zod";
import type { Mouth } from "./mouth.ts";
import { KEYS } from "./providers.ts";
import type { Voice } from "./schema.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Vault } from "./vault.ts";

const CALL_MS = 30_000;
/** Longer than this reads as not having heard. */
const SOON_MS = 5_000;
const TAMIL = /\p{Script=Tamil}/u;
const MAX_TEXT = 1000;
const MAX_SOUND_BYTES = 20_000_000;
const ADDRESS = {
  elevenlabs: "https://api.elevenlabs.io",
  gemini: "https://generativelanguage.googleapis.com",
};
export const ELEVENLABS_KEY = "elevenlabs.api-key";

export interface Sound {
  /** 16-bit, one channel, little-endian. */
  pcm: Buffer;
  rate: number;
}

/** https://ai.google.dev/gemini-api/docs/speech-generation#prebuilt-voices */
const GEMINI_VOICES = ["Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede"];

const elevenVoices = z.object({
  voices: z.array(z.object({ voice_id: z.string(), name: z.string() })),
});
/** https://elevenlabs.io/docs/eleven-api/resources/errors */
const refusal = z.object({
  detail: z.object({
    type: z.string().optional(),
    code: z.string().optional(),
    status: z.string().optional(),
  }),
});
const geminiAnswer = z.object({
  steps: z.array(
    z.object({
      type: z.string(),
      content: z.array(z.object({ type: z.string(), data: z.string().optional() })).optional(),
    }),
  ),
});

type LocalVoice = Pick<Mouth, "ready" | "speak"> & Partial<Pick<Mouth, "keepsUp">>;

/** Speaks with the voice on this computer, or with a paid one that the owner has set up. */
export class Voices {
  readonly #vault: Vault;
  readonly #fetch: typeof fetch;

  readonly #mouth: LocalVoice | undefined;

  constructor(vault: Vault, request: typeof fetch = fetch, mouth?: LocalVoice) {
    this.#vault = vault;
    this.#fetch = request;
    this.#mouth = mouth;
  }

  /** Whether this voice can speak now. A paid one says itself what is missing. */
  canSpeak(voice: Voice): boolean {
    return voice.kind !== "system" || Boolean(this.#mouth?.ready());
  }

  /** Connects to a paid voice while the bot still writes. Sends no key and no text. */
  open(voice: Voice): void {
    const [address] = voice.kind === "system" ? [] : [ADDRESS[voice.kind]];
    if (!address) return;
    const init = {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(CALL_MS),
    } as const;
    // Any answer will do, and without one the sentence itself will say what is wrong.
    void this.#fetch(address, init).then(
      (response) => response.body?.cancel(),
      () => {},
    );
  }

  /**
   * The sound of a sentence that somebody waits to hear, or nothing when it cannot be had in time. Then
   * the page says it with a voice of the system. Never changes to a paid voice by itself.
   */
  async soon(
    voice: Voice,
    text: string,
    signal?: AbortSignal,
    hurry = false,
  ): Promise<Sound | undefined> {
    const local: Voice = { kind: "system", name: "" };
    for (const one of voice.kind === "system" ? [voice] : [voice, local]) {
      const isHere = this.canSpeak(one) && this.#mouth?.keepsUp?.() !== false;
      // The voice here has no Tamil, and a paid one is not chosen for the owner.
      if (one.kind === "system" && (!isHere || TAMIL.test(text))) return undefined;
      const late = AbortSignal.any([AbortSignal.timeout(SOON_MS), ...(signal ? [signal] : [])]);
      const waited = new Promise<undefined>((resolve) => {
        if (late.aborted) resolve(undefined);
        late.addEventListener("abort", () => resolve(undefined), { once: true });
      });
      // The local voice cannot be interrupted in a sentence, so it is no longer waited for.
      const said = this.#own(one, text, late, hurry).catch(() => undefined);
      const sound = await Promise.race([said, waited]);
      signal?.throwIfAborted();
      if (sound) return sound;
    }
    return undefined;
  }

  /** Not `speak`: that one lets a paid voice say Tamil, which the owner may not have chosen here. */
  #own(voice: Voice, text: string, signal: AbortSignal, hurry: boolean): Promise<Sound> {
    if (voice.kind !== "system") return this.speak(voice, text, signal);
    if (!this.#mouth) return Promise.reject(new NotStartedError("There is no voice here."));
    return this.#mouth.speak(voice.name, text, signal, hurry ? "hurry" : undefined);
  }

  /** With `key`, tries that one, which is not saved yet. */
  async list(kind: "elevenlabs" | "gemini", key?: string): Promise<{ id: string; name: string }[]> {
    if (kind === "gemini") return GEMINI_VOICES.map((name) => ({ id: name, name }));
    const answer = await this.#ask(`${ADDRESS.elevenlabs}/v2/voices?page_size=100`, {
      headers: { "xi-api-key": key ?? this.#key("elevenlabs") },
    });
    const { voices } = elevenVoices.parse(JSON.parse(answer.toString()));
    return voices.map(({ voice_id: id, name }) => ({ id, name }));
  }

  async #paid(signal?: AbortSignal): Promise<Voice | undefined> {
    signal?.throwIfAborted();
    if (this.#vault.get(KEYS.gemini ?? ""))
      return { kind: "gemini", name: GEMINI_VOICES[0] as string };
    if (!this.#vault.get(ELEVENLABS_KEY)) return undefined;
    const [first] = await this.list("elevenlabs");
    return first && { kind: "elevenlabs", name: first.id };
  }

  async speak(voice: Voice, text: string, signal?: AbortSignal, pace?: Pace): Promise<Sound> {
    const words = text.slice(0, MAX_TEXT);
    if (voice.kind === "system") {
      // The voice here has no Tamil, so a paid voice says it when the owner has set one up.
      if (TAMIL.test(words)) {
        const paid = await this.#paid(signal);
        if (paid) return this.speak(paid, words, signal);
      }
      if (!this.#mouth) throw new NotStartedError("There is no voice on this computer.");
      return this.#mouth.speak(voice.name, words, signal, pace);
    }
    if (voice.kind === "elevenlabs") {
      const pcm = await this.#ask(
        `${ADDRESS.elevenlabs}/v1/text-to-speech/${encodeURIComponent(voice.name)}?output_format=pcm_24000`,
        {
          method: "POST",
          headers: {
            "xi-api-key": this.#key("elevenlabs"),
            "content-type": "application/json",
          },
          body: JSON.stringify({ text: words, model_id: "eleven_flash_v2_5" }),
        },
        signal,
      );
      return { pcm: pcm.subarray(0, pcm.length - (pcm.length % 2)), rate: 24_000 };
    }
    const answer = await this.#ask(
      `${ADDRESS.gemini}/v1beta/interactions`,
      {
        method: "POST",
        headers: { "x-goog-api-key": this.#key("gemini"), "content-type": "application/json" },
        body: JSON.stringify({
          model: "gemini-3.8-flash-tts",
          input: [{ type: "user_input", content: [{ type: "text", text: words }] }],
          response_format: { type: "audio" },
          generation_config: { speech_config: [{ voice: voice.name }] },
        }),
      },
      signal,
    );
    const { steps } = geminiAnswer.parse(JSON.parse(answer.toString()));
    const sound = steps
      .filter(({ type }) => type === "model_output")
      .flatMap(({ content }) => content ?? [])
      .findLast(({ type, data }) => type === "audio" && data);
    if (!sound?.data) throw new NotStartedError("Google sent no sound.");
    return readWav(Buffer.from(sound.data, "base64"));
  }

  #key(kind: "elevenlabs" | "gemini"): string {
    const key = this.#vault.get(kind === "gemini" ? (KEYS.gemini ?? "") : ELEVENLABS_KEY);
    if (!key) {
      const name = kind === "gemini" ? "Gemini" : "ElevenLabs";
      throw new NotStartedError(`Add your ${name} key first.`);
    }
    return key;
  }

  async #ask(address: string, init: RequestInit, signal?: AbortSignal): Promise<Buffer> {
    const limits = [AbortSignal.timeout(CALL_MS), ...(signal ? [signal] : [])];
    let response: Response;
    let body: Buffer;
    try {
      response = await this.#fetch(address, {
        ...init,
        redirect: "error",
        signal: AbortSignal.any(limits),
      });
      body = Buffer.from(await response.arrayBuffer());
    } catch {
      throw new NotStartedError("The voice service did not answer.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new NotStartedError(whyRefused(body));
    }
    if (!response.ok) throw new NotStartedError(`The voice service refused (${response.status}).`);
    if (body.length > MAX_SOUND_BYTES) throw new NotStartedError("The answer is too long.");
    return body;
  }
}

/** ElevenLabs answers 401 for a wrong key, for one that may not do this and for spent credits. */
function whyRefused(body: Buffer): string {
  const { data } = refusal.safeParse(parsed(body));
  const why = [data?.detail.code, data?.detail.status, data?.detail.type].join(" ");
  if (/permission|authorization_error/.test(why)) {
    return "This key is limited. In ElevenLabs, allow it Text to Speech, and Voices for reading.";
  }
  if (/quota|credit/.test(why)) return "There are no ElevenLabs credits left for this key.";
  return "The voice service does not accept this key.";
}

function parsed(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString());
  } catch {
    return undefined;
  }
}

/** Puts the header in front that a browser needs to play it. */
export function writeWav({ pcm, rate }: Sound): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8, "latin1");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "latin1");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** Finds the samples in a WAV file. Without a header it is plain 24 kHz sound. */
export function readWav(file: Buffer): Sound {
  if (file.toString("latin1", 0, 4) !== "RIFF") return { pcm: file, rate: 24_000 };
  let rate = 24_000;
  for (let at = 12; at + 8 <= file.length; ) {
    const name = file.toString("latin1", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    if (name === "fmt ") {
      const [format, channels, bits] = [8, 10, 22].map((part) => file.readUInt16LE(at + part));
      if (format !== 1 || channels !== 1 || bits !== 16) break;
      rate = file.readUInt32LE(at + 12);
    }
    if (name === "data") return { pcm: file.subarray(at + 8, at + 8 + size), rate };
    at += 8 + size + (size % 2);
  }
  throw new NotStartedError("This sound has a format that is not supported.");
}

/** What can be read out loud: no code, no signs, no addresses. */
export function speakable(text: string): string {
  return (
    text
      .replace(/```[\s\S]*?(```|$)/g, " ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "a link")
      .replace(/^\s*(#{1,6}|[-*>]|\|)\s*/gm, "")
      // "user_id" is two words. Other underscores only mark emphasis.
      .replace(/(?<=[\p{L}\d])_(?=[\p{L}\d])/gu, " ")
      .replace(/[*_`|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** "hurry" is for the first words of an answer, "relaxed" for a talk among people. */
export type Pace = "hurry" | "relaxed";

/** About this much is spoken at a time, so that the first words come soon. */
const PIECE = 220;

/** Text cut at the ends of sentences into pieces that are spoken one after another. */
export function pieces(text: string): string[] {
  const parts: string[] = [];
  // A point inside a number or an address does not end a sentence: a space has to follow it.
  for (const sentence of text.split(/(?<=[.?!।])\s+/)) {
    const last = parts.at(-1);
    // The first piece stays short. Later ones are made while the one before is heard.
    if (last !== undefined && parts.length > 1 && last.length + sentence.length < PIECE) {
      parts[parts.length - 1] = `${last} ${sentence}`;
      continue;
    }
    for (let at = 0; at < sentence.length; at += PIECE) parts.push(sentence.slice(at, at + PIECE));
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

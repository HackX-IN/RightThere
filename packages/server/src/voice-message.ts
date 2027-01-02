import type { Hearing } from "./ears.ts";
import { FileError } from "./files.ts";

export const VOICE_TYPE = "audio/wav";
const RATE = 16_000;
const HEADER = 44;
const MAX_SECONDS = 5 * 60;
/** The speech model needs more and more memory for one long piece, so it gets shorter ones. */
const PIECE = 28 * RATE;
const LOOK_BACK = 8 * RATE;
const STEP = RATE / 10;

export interface VoiceMessage {
  name: string;
  type: typeof VOICE_TYPE;
  data: Uint8Array;
}

/** Only the one plain form that our own recorder writes: 16 kHz, one channel, 16 bits. */
export async function readVoice(file: File): Promise<VoiceMessage> {
  if (file.size > HEADER + MAX_SECONDS * RATE * 2 + RATE) {
    throw new FileError("A voice message can be at most 5 minutes long.");
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(data.buffer);
  const word = (at: number) => Buffer.from(data.subarray(at, at + 4)).toString("latin1");
  const isPlain =
    data.length > HEADER &&
    data.length % 2 === 0 &&
    word(0) === "RIFF" &&
    word(8) === "WAVE" &&
    word(12) === "fmt " &&
    word(36) === "data" &&
    view.getUint16(20, true) === 1 &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === RATE &&
    view.getUint16(34, true) === 16;
  if (!isPlain) throw new FileError("This is not a voice message that RightThere recorded.");
  return { name: "Voice message.wav", type: VOICE_TYPE, data };
}

export const secondsOf = ({ data }: VoiceMessage) => (data.length - HEADER) / 2 / RATE;

/** Writes it down on this computer. */
export async function writeDown(
  { data }: VoiceMessage,
  ears: Pick<Hearing, "transcribe">,
  signal?: AbortSignal,
): Promise<string> {
  const view = new DataView(data.buffer, data.byteOffset + HEADER);
  const samples = Float32Array.from(
    { length: view.byteLength / 2 },
    (_, index) => view.getInt16(index * 2, true) / 32_768,
  );
  const said: string[] = [];
  for (let from = 0; from < samples.length; ) {
    signal?.throwIfAborted();
    const to = samples.length - from <= PIECE ? samples.length : quietest(samples, from + PIECE);
    said.push(await ears.transcribe(samples.slice(from, to)));
    from = to;
  }
  signal?.throwIfAborted();
  const text = said.filter(Boolean).join(" ").trim();
  if (!text) throw new FileError("No words could be heard. Try again, closer to the microphone.");
  return text;
}

/** A place shortly before `end` where nobody speaks, so that no word is cut in two. */
function quietest(samples: Float32Array, end: number): number {
  let best = end;
  let least = Number.POSITIVE_INFINITY;
  for (let at = end - LOOK_BACK; at < end; at += STEP) {
    let loud = 0;
    for (let index = at; index < at + STEP; index++) loud += Math.abs(samples[index] ?? 0);
    if (loud < least) {
      least = loud;
      best = at + STEP / 2;
    }
  }
  return best;
}

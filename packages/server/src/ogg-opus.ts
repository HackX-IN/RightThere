/** Telegram's voice notes: Opus in an Ogg file. https://www.rfc-editor.org/rfc/rfc7845 */
import { createRequire } from "node:module";
import type { Sound } from "./voices.ts";

const OpusScript = createRequire(import.meta.url)("opusscript") as typeof import("opusscript");

/** Granule positions count at this rate, whatever the sound was made at. */
const RATE = 48_000;
/** 20 ms. */
const FRAME = RATE / 50;
/** What a decoder throws away at the start, while the encoder settles. */
const PRE_SKIP = 312;
const PER_PAGE = 50;

const CRC = Array.from({ length: 256 }, (_, index) => {
  let crc = index << 24;
  for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000_0000 ? (crc << 1) ^ 0x04c1_1db7 : crc << 1;
  return crc >>> 0;
});

/** The packets of a file with one stream, without its two headers. */
function packets(file: Buffer): Buffer[] {
  const found: Buffer[] = [];
  let parts: Buffer[] = [];
  for (let at = 0; at + 27 <= file.length; ) {
    if (file.toString("latin1", at, at + 4) !== "OggS") break;
    const count = file[at + 26] ?? 0;
    let body = at + 27 + count;
    for (const size of file.subarray(at + 27, at + 27 + count)) {
      parts.push(file.subarray(body, body + size));
      body += size;
      if (size === 255) continue;
      found.push(Buffer.concat(parts));
      parts = [];
    }
    at = body;
  }
  if (found[0]?.toString("latin1", 0, 8) !== "OpusHead") throw new Error("Not an Opus file.");
  return found.slice(2);
}

/** 16-bit sound, one channel, at `rate`. Stops with an error past `maxSeconds`. */
export function readOggOpus(file: Buffer, rate: 16_000, maxSeconds: number): Sound {
  const decoder = new OpusScript(rate, 1, OpusScript.Application.AUDIO);
  try {
    const heard: Buffer[] = [];
    let size = 0;
    for (const packet of packets(file)) {
      if (packet.length === 0 || packet.length > OpusScript.MAX_PACKET_SIZE) continue;
      const pcm = decoder.decode(packet);
      size += pcm.length;
      if (size > maxSeconds * rate * 2) throw new Error("Too long.");
      heard.push(pcm);
    }
    return { pcm: Buffer.concat(heard), rate };
  } finally {
    decoder.delete();
  }
}

/** To 48 kHz, along straight lines between the samples, which is enough for speech. */
function resample({ pcm, rate }: Sound): Buffer {
  if (rate === RATE) return pcm;
  const from = pcm.length / 2;
  const out = Buffer.alloc(Math.floor((from * RATE) / rate) * 2);
  for (let index = 0; index < out.length / 2; index++) {
    const at = (index * rate) / RATE;
    const low = Math.floor(at);
    const first = pcm.readInt16LE(low * 2);
    const next = pcm.readInt16LE(Math.min(low + 1, from - 1) * 2);
    out.writeInt16LE(Math.round(first + (next - first) * (at - low)), index * 2);
  }
  return out;
}

/** Sounds one after another in one voice note. */
export function writeOggOpus(sounds: Sound[]): Buffer {
  const pcm = Buffer.concat(sounds.map(resample));
  const samples = pcm.length / 2;
  const encoder = new OpusScript(RATE, 1, OpusScript.Application.VOIP);
  const encoded: Buffer[] = [];
  try {
    for (let at = 0; at < samples + PRE_SKIP; at += FRAME) {
      const frame = Buffer.alloc(FRAME * 2);
      pcm.copy(frame, 0, Math.min(at * 2, pcm.length), Math.min((at + FRAME) * 2, pcm.length));
      encoded.push(encoder.encode(frame, FRAME));
    }
  } finally {
    encoder.delete();
  }

  const head = Buffer.alloc(19);
  head.write("OpusHead", "latin1");
  head.set([1, 1], 8);
  head.writeUInt16LE(PRE_SKIP, 10);
  head.writeUInt32LE(RATE, 12);
  const tags = Buffer.alloc(16);
  tags.write("OpusTags", "latin1");

  const pages = [page([head], 0, 0, 2), page([tags], 0, 1, 0)];
  for (let at = 0; at < encoded.length; at += PER_PAGE) {
    const last = at + PER_PAGE >= encoded.length;
    // The end says where the sound stops, so that the filled up last frame is cut off.
    const granule = last ? samples + PRE_SKIP : (at + PER_PAGE) * FRAME;
    pages.push(page(encoded.slice(at, at + PER_PAGE), granule, pages.length, last ? 4 : 0));
  }
  return Buffer.concat(pages);
}

function page(held: Buffer[], granule: number, sequence: number, type: number): Buffer {
  const sizes = held.flatMap(({ length }) => [
    ...Array<number>(Math.floor(length / 255)).fill(255),
    length % 255,
  ]);
  const header = Buffer.alloc(27 + sizes.length);
  header.write("OggS", "latin1");
  header[5] = type;
  header.writeBigUInt64LE(BigInt(granule), 6);
  header.writeUInt32LE(1, 14);
  header.writeUInt32LE(sequence, 18);
  header[26] = sizes.length;
  header.set(sizes, 27);
  const whole = Buffer.concat([header, ...held]);
  let crc = 0;
  for (const byte of whole) crc = ((crc << 8) ^ (CRC[((crc >>> 24) ^ byte) & 255] ?? 0)) >>> 0;
  whole.writeUInt32LE(crc, 22);
  return whole;
}

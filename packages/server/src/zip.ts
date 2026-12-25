import { inflateRawSync } from "node:zlib";

/**
 * Reads single entries of a zip file, which is what .docx and .xlsx are. The file comes from
 * anyone, so nothing it says about itself is trusted: entries are counted, what is unpacked is
 * limited while it is unpacked, and nothing is ever written to disk.
 */
const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
export const MAX_ENTRIES = 2000;
/** All entries that are read from one file, together. */
export const MAX_UNPACKED = 30 * 1024 * 1024;

export class ZipError extends Error {
  override name = "ZipError";
}

interface Entry {
  flags: number;
  method: number;
  packed: number;
  offset: number;
}

export interface Zip {
  names: string[];
  /** Nothing when there is no such entry. */
  read(name: string): Buffer | undefined;
}

export function openZip(bytes: Uint8Array): Zip {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = guard(() => directory(data));
  let left = MAX_UNPACKED;
  return {
    names: [...entries.keys()],
    read: (name) => {
      const entry = entries.get(name);
      if (!entry) return undefined;
      const out = guard(() => unpack(data, entry, left));
      left -= out.length;
      return out;
    },
  };
}

/** A broken file makes reads go past its end. */
function guard<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof ZipError) throw error;
    const large = (error as { code?: unknown } | null)?.code === "ERR_BUFFER_TOO_LARGE";
    throw new ZipError(large ? "too large" : "damaged");
  }
}

function directory(data: Buffer): Map<string, Entry> {
  // The end record is followed only by a comment of at most 65,535 bytes.
  let end = data.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && data.readUInt32LE(end) !== END) end--;
  if (end < first) throw new ZipError("damaged");
  const count = data.readUInt16LE(end + 10);
  if (count > MAX_ENTRIES) throw new ZipError("too large");
  let at = data.readUInt32LE(end + 16);
  const entries = new Map<string, Entry>();
  for (let n = 0; n < count; n++) {
    if (data.readUInt32LE(at) !== CENTRAL) throw new ZipError("damaged");
    const nameLength = data.readUInt16LE(at + 28);
    const name = data.toString("utf8", at + 46, at + 46 + nameLength);
    entries.set(name, {
      flags: data.readUInt16LE(at + 8),
      method: data.readUInt16LE(at + 10),
      packed: data.readUInt32LE(at + 20),
      offset: data.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  return entries;
}

function unpack(data: Buffer, { flags, method, packed, offset }: Entry, limit: number): Buffer {
  if (flags & 1) throw new ZipError("locked");
  if (data.readUInt32LE(offset) !== LOCAL) throw new ZipError("damaged");
  const start = offset + 30 + data.readUInt16LE(offset + 26) + data.readUInt16LE(offset + 28);
  if (start + packed > data.length) throw new ZipError("damaged");
  const body = data.subarray(start, start + packed);
  if (method === 8) return inflateRawSync(body, { maxOutputLength: Math.max(1, limit) });
  if (method !== 0) throw new ZipError("damaged");
  if (body.length > limit) throw new ZipError("too large");
  return body;
}

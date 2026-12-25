import { writeFileSync } from "node:fs";

const RATE = 48_000;

/** A sound file with something like a voice for 1.2 seconds and then 3 seconds of silence. */
export function writeVoice(path: string): void {
  const samples = new Int16Array(RATE * 4.2);
  for (let i = 0; i < RATE * 1.2; i++) {
    const at = i / RATE;
    let sum = 0;
    for (let harmonic = 1; harmonic <= 12; harmonic++) {
      sum += Math.sin(2 * Math.PI * (140 + 20 * Math.sin(9 * at)) * harmonic * at) / harmonic;
    }
    samples[i] = sum * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * at)) * 8_000;
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(samples.byteLength, 40);
  writeFileSync(path, Buffer.concat([head, Buffer.from(samples.buffer)]));
}

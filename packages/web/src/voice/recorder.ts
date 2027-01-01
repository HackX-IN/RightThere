const RATE = 16_000;
const HEADER = 44;
/** The server takes no longer ones. */
export const MAX_SECONDS = 5 * 60;

export interface Recording {
  seconds: () => number;
  /** Ends the recording and gives it as a file. */
  finish: () => File;
  /** What was recorded until now, while it goes on. */
  soFar: () => File;
  /** Forgets all but the end, for a microphone that only waits for somebody to speak. */
  keepLast: (seconds: number) => void;
  /** Lets go of the microphone. What was said is thrown away. */
  cancel: () => void;
}

/** Records the microphone in this page. `heard` gets the loudness of each tenth of a second. */
export async function record(heard: (level: number) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const context = new AudioContext({ sampleRate: RATE });
  const pieces: Float32Array[] = [];
  let length = 0;
  const cancel = () => {
    for (const track of stream.getTracks()) track.stop();
    if (context.state !== "closed") void context.close();
  };
  // Whatever fails here, the microphone must not stay open.
  try {
    await context.audioWorklet.addModule("/mic.js");
    const ear = new AudioWorkletNode(context, "mic");
    ear.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (length >= MAX_SECONDS * RATE) return;
      pieces.push(data);
      length += data.length;
      heard(loudness(data));
    };
    context.createMediaStreamSource(stream).connect(ear);
  } catch (error) {
    cancel();
    throw error;
  }
  return {
    seconds: () => length / RATE,
    keepLast: (seconds) => {
      while (pieces[0] && length - pieces[0].length >= seconds * RATE) {
        length -= pieces.shift()?.length ?? 0;
      }
    },
    soFar: () => wav(pieces, length),
    finish: () => {
      cancel();
      return wav(pieces, length);
    },
    cancel,
  };
}

/** From 0 to 1, stretched so that normal speech fills most of it. */
function loudness(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index++) sum += (samples[index] ?? 0) ** 2;
  return Math.min(1, Math.sqrt(sum / Math.max(samples.length, 1)) * 7);
}

function wav(pieces: Float32Array[], length: number): File {
  const view = new DataView(new ArrayBuffer(HEADER + length * 2));
  const write = (at: number, text: string) => {
    for (const [index, letter] of [...text].entries()) {
      view.setUint8(at + index, letter.charCodeAt(0));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length * 2, true);
  let at = HEADER;
  for (const piece of pieces) {
    for (const sample of piece) {
      view.setInt16(at, Math.max(-1, Math.min(1, sample)) * 32_767, true);
      at += 2;
    }
  }
  return new File([view.buffer], "Voice message.wav", { type: "audio/wav" });
}

export const secondsIn = (size: number) => Math.max(0, size - HEADER) / 2 / RATE;

/** The loudness over the whole recording, in as many bars as fit. */
export async function barsOf(file: Blob, count: number): Promise<number[]> {
  const samples = new Int16Array(await file.slice(HEADER).arrayBuffer());
  const step = Math.max(1, Math.floor(samples.length / count));
  return Array.from({ length: count }, (_, index) =>
    loudness(
      Float32Array.from(samples.subarray(index * step, (index + 1) * step), (s) => s / 32_768),
    ),
  );
}

export const clockOf = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

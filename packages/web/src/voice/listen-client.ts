import { api } from "../lib/api.ts";

const RATE = 16_000;
const YOU = 0;
const OTHERS = 1;

/** Its message is written for the owner. */
export class ListenError extends Error {}

let stopCurrent: (() => void) | undefined;

/**
 * Sends the microphone and the sound of the computer to the bot, for a meeting the owner joined in
 * any app. Ends when the bot is taken out, or when the owner stops sharing the sound.
 */
export async function startListening(input: { botId: string; title: string }): Promise<string> {
  stopCurrent?.();
  const streams: MediaStream[] = [];
  let context: AudioContext | undefined;
  let socket: WebSocket | undefined;
  let left = false;
  const stop = () => {
    if (left) return;
    left = true;
    if (stopCurrent === stop) stopCurrent = undefined;
    for (const track of streams.flatMap((stream) => stream.getTracks())) track.stop();
    void context?.close();
    socket?.close();
  };
  stopCurrent = stop;
  try {
    const computer = await shareSound();
    streams.push(computer);
    const microphone = await navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .catch(() => {
        throw new ListenError("RightThere may not use the microphone. Allow it, then start again.");
      });
    streams.push(microphone);
    context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule("/mic.js");
    const { id, ticket } = await api.meetings.listen(input);
    const opened = new WebSocket(`${location.origin.replace(/^http/, "ws")}/listen`);
    socket = opened;
    opened.onopen = () => opened.send(JSON.stringify({ ticket }));
    opened.onclose = stop;
    for (const [from, stream] of [
      [YOU, microphone],
      [OTHERS, computer],
    ] as const) {
      const ear = new AudioWorkletNode(context, "mic", {
        // Both sides of a stereo sound count.
        channelCount: 1,
        channelCountMode: "explicit",
      });
      ear.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (opened.readyState !== WebSocket.OPEN) return;
        const piece = new Int16Array(data.length + 1);
        piece[0] = from;
        for (const [index, sample] of data.entries()) {
          piece[index + 1] = Math.max(-1, Math.min(1, sample)) * 32_767;
        }
        opened.send(piece);
      };
      context.createMediaStreamSource(stream).connect(ear);
      stream.getAudioTracks()[0]?.addEventListener("ended", stop);
    }
    return id;
  } catch (error) {
    stop();
    throw error;
  }
}

async function shareSound(): Promise<MediaStream> {
  let shared: MediaStream;
  try {
    shared = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    throw new ListenError("The sound of this computer was not shared. Start again and allow it.");
  }
  // Only the sound is wanted. Browsers do not offer it without a picture.
  for (const track of shared.getVideoTracks()) track.stop();
  if (shared.getAudioTracks().length === 0) {
    throw new ListenError("No sound was shared. Start again and turn on “share audio”.");
  }
  return shared;
}

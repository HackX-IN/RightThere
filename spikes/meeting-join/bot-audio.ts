// Gives a browser page a made-up microphone and captures what the page hears over WebRTC.
// Launch Chrome with BOT_BROWSER_ARGS: they keep the owner's real microphone and camera out of reach
// even if a page finds another way to ask for them.
import type { BrowserContext, Page } from "playwright-core";

export const BOT_BROWSER_ARGS = [
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
  "--mute-audio",
];

export interface HeardAudio {
  samples: Float32Array;
  sampleRate: number;
}

interface PageHooks {
  __botSpeak(base64: string, sampleRate: number): void;
  __botHeard(base64: string, sampleRate: number): void;
}

export async function installBotAudio(
  context: BrowserContext,
  onHeard: (audio: HeardAudio) => void,
): Promise<void> {
  await context.exposeFunction("__botHeard", (base64: string, sampleRate: number) => {
    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    onHeard({ samples: new Float32Array(bytes.buffer), sampleRate });
  });
  await context.addInitScript(pageHooks);
}

/** Plays mono samples into the page's made-up microphone. */
export async function speak(page: Page, samples: Float32Array, sampleRate: number): Promise<void> {
  const base64 = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString(
    "base64",
  );
  await page.evaluate(([data, rate]) => (window as unknown as PageHooks).__botSpeak(data, rate), [
    base64,
    sampleRate,
  ] as const);
}

// Runs inside the page, so it must not use anything from this file. It loads no scripts, because
// meeting sites forbid that in their content security policy.
function pageHooks(): void {
  const hooks = window as unknown as PageHooks;
  const media = navigator.mediaDevices;
  if (!media) return;

  let audio: { context: AudioContext; microphone: MediaStreamAudioDestinationNode } | undefined;
  let speakUntil = 0;
  const getAudio = () => {
    if (!audio) {
      const context = new AudioContext();
      audio = { context, microphone: context.createMediaStreamDestination() };
    }
    return audio;
  };

  hooks.__botSpeak = (base64, sampleRate) => {
    const { context, microphone } = getAudio();
    const samples = new Float32Array(
      Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)).buffer,
    );
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(microphone);
    speakUntil = Math.max(speakUntil, context.currentTime);
    source.start(speakUntil);
    speakUntil += buffer.duration;
  };

  MediaDevices.prototype.getUserMedia = async (constraints = {}) => {
    const stream = new MediaStream();
    if (constraints.audio) {
      for (const track of getAudio().microphone.stream.getAudioTracks()) {
        stream.addTrack(track.clone());
      }
    }
    if (constraints.video) {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      canvas.getContext("2d")?.fillRect(0, 0, 640, 360);
      for (const track of canvas.captureStream(1).getVideoTracks()) stream.addTrack(track);
    }
    return stream;
  };

  const listen = (track: MediaStreamTrack) => {
    const { context } = getAudio();
    const stream = new MediaStream([track]);
    // Chrome sends remote audio to Web Audio only while a media element also plays it.
    const element = new Audio();
    element.muted = true;
    element.srcObject = stream;
    void element.play().catch(() => {});
    // An audio worklet would need a script URL, which meeting sites block.
    const tap = context.createScriptProcessor(4096, 1, 1);
    tap.onaudioprocess = (event) => {
      const samples = event.inputBuffer.getChannelData(0);
      const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      hooks.__botHeard(btoa(binary), context.sampleRate);
    };
    context.createMediaStreamSource(stream).connect(tap);
    tap.connect(context.destination);
    track.addEventListener("ended", () => tap.disconnect());
  };

  const NativePeerConnection = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends NativePeerConnection {
    constructor(configuration?: RTCConfiguration) {
      super(configuration);
      this.addEventListener("track", ({ track }) => {
        if (track.kind === "audio") listen(track);
      });
    }
  };
}

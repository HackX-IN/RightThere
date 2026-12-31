import { api } from "./api.ts";
import { BELL, BELL_SECONDS, PARTIALS } from "./chime-notes.ts";
import { preference } from "./preferences.ts";

/** Plays one sound to its end, or until `stopped`. `started` gets the way to hold it for a moment. */
export async function play(
  sound: Blob,
  stopped: AbortSignal,
  started?: (playing: { pause: () => void; resume: () => void }) => void,
): Promise<void> {
  const address = URL.createObjectURL(sound);
  const audio = new Audio(address);
  try {
    const over = new Promise<void>((resolve) => {
      audio.addEventListener("ended", () => resolve(), { once: true });
      stopped.addEventListener("abort", () => resolve(), { once: true });
    });
    await audio.play();
    started?.({
      pause: () => audio.pause(),
      resume: () => void audio.play().catch(() => {}),
    });
    await over;
  } finally {
    audio.pause();
    URL.revokeObjectURL(address);
  }
}

/** Rings the reminder's bell and waits for it to die away. */
export async function bell(): Promise<void> {
  const context = new AudioContext();
  for (const { pitch, at, length } of BELL) {
    for (const { times, loud, lasts } of PARTIALS) {
      const note = context.createOscillator();
      const volume = context.createGain();
      const from = context.currentTime + at;
      note.frequency.value = pitch * times;
      volume.gain.setValueAtTime(0.0001, from);
      volume.gain.exponentialRampToValueAtTime(loud, from + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, from + length * lasts);
      note.connect(volume).connect(context.destination);
      note.start(from);
      note.stop(from + length * lasts + 0.02);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, BELL_SECONDS * 1000));
  await context.close();
}

/** What a schedule wrote is heard: the bell, and then the bot's voice if the owner wants it. */
export async function remind(messageId: number): Promise<void> {
  if (preference("reminder-sound") === "on") await bell();
  if (preference("reminder-voice") !== "on") return;
  // Only the start: a long report is for reading.
  const { sound } = await api.voice.read({ messageId, piece: 0 });
  await play(sound, AbortSignal.timeout(60_000));
}

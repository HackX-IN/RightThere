import { api, errorText } from "../lib/api.ts";
import { preference } from "../lib/preferences.ts";
import { play } from "../lib/sound.ts";
import { record } from "./recorder.ts";
import { TalkError, type TalkParts } from "./talk.ts";

/** Our server's own words about what went wrong, or `otherwise`. */
const clear = (otherwise: string) => (error: unknown) => {
  throw new TalkError(errorText(error, otherwise));
};

/** What a talk does with this page's microphone and loudspeaker, for the chat that `chat` names. */
export function talkParts(chat: () => string | undefined): TalkParts {
  /** The task that "stop" means is the one that was asked for, also when another chat is open now. */
  let asked: string | undefined;
  return {
    record,
    prepare: () => {
      const threadId = chat();
      // Without it the answer only comes later.
      if (threadId) api.voice.prepare({ threadId }).catch(() => {});
    },
    hear: (audio, over, signal) =>
      api.voice
        .hear({ audio, ...(over && { over }) }, { signal })
        .catch(clear("It could not be written down. Try again.")),
    meansStop: async (text, signal) => {
      const threadId = chat();
      return !!threadId && (await api.voice.meansStop({ threadId, text }, { signal }));
    },
    ask: async (text) => {
      const threadId = chat();
      if (!threadId) throw new TalkError("There is no chat yet. Open RightThere first.");
      const { replies } = await api.voice
        .ask({ threadId, text })
        .catch(clear("It was not sent. Try again."));
      asked = threadId;
      return replies;
    },
    stopTask: async () => {
      const threadId = asked ?? chat();
      if (threadId) await api.voice.stop({ threadId });
    },
    spoken: (place, signal) =>
      api.voice
        .spoken(place, { signal })
        .catch(clear("The answer is in the chat. It could not be read aloud.")),
    handedOver: async (replies, signal) =>
      (await api.voice.handedOver({ replies }, { signal })).replies,
    play: async ({ text, sound }, signal, started) => {
      if (!sound) return sayPlainly(text, signal, started);
      await play(sound, signal, started);
      return !signal.aborted;
    },
    offer: (replies) => api.voice.offer({ replies }),
    readBack: (place, signal) =>
      api.voice.readBack(place, { signal }).catch(clear("It could not be read aloud.")),
    readToEnd: (token) => api.voice.readToEnd({ token }),
    answer: (audio, token, signal) =>
      api.voice.answer({ audio, token }, { signal }).catch(clear("Nothing was approved.")),
    carryOut: async (token) =>
      (await api.voice.carryOut({ token }).catch(clear("Look at the card in the chat."))).replies,
    isHandsFree: () => preference("talk-hands-free") === "on",
    canInterrupt: () => preference("talk-over") === "on",
  };
}

const LANGUAGES = [
  { script: /\p{Script=Devanagari}/u, language: "hi" },
  { script: /\p{Script=Tamil}/u, language: "ta" },
];

/**
 * A voice that the system has on this computer. Returns whether it said all of it. Some voices of a browser send the text to a server, so
 * those are never used. Without a fitting one the words are only shown.
 */
async function sayPlainly(
  text: string,
  signal: AbortSignal,
  started: (playing: { pause: () => void; resume: () => void }) => void,
): Promise<boolean> {
  const language = LANGUAGES.find(({ script }) => script.test(text))?.language ?? "en";
  const fits = (await systemVoices()).filter(
    (voice) => voice.localService && voice.lang.toLowerCase().startsWith(language),
  );
  const voice = fits.find((one) => one.default) ?? fits[0];
  if (signal.aborted) return false;
  if (!voice) {
    await shownFor(text, signal);
    return false;
  }
  const speech = new SpeechSynthesisUtterance(text);
  speech.voice = voice;
  speech.lang = voice.lang;
  return new Promise<boolean>((resolve) => {
    speech.onend = () => resolve(!signal.aborted);
    speech.onerror = () => resolve(false);
    signal.addEventListener(
      "abort",
      () => {
        speechSynthesis.cancel();
        resolve(false);
      },
      { once: true },
    );
    started({ pause: () => speechSynthesis.pause(), resume: () => speechSynthesis.resume() });
    speechSynthesis.speak(speech);
  });
}

/** The list is empty until the browser has asked the system for it. */
async function systemVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof speechSynthesis === "undefined") return [];
  if (speechSynthesis.getVoices().length === 0) {
    await new Promise<void>((resolve) => {
      speechSynthesis.addEventListener("voiceschanged", () => resolve(), { once: true });
      setTimeout(resolve, 500);
    });
  }
  return speechSynthesis.getVoices();
}

/** About as long as reading it takes. */
const shownFor = (text: string, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 1_000 + text.length * 45);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

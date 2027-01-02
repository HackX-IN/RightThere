import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Recording } from "../src/voice/recorder.ts";
import { type Playing, Talk, TalkError, type TalkParts } from "../src/voice/talk.ts";
import { endsShortcut, keysOf, Presses, shortcutOf } from "../src/voice/talk-key.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

interface Microphone {
  level: (level: number) => void;
  open: boolean;
}

/** `heard` are the words of each recording, in turn. `sentences` are what the bot says. */
function setUp(options: {
  heard?: { text: string; stop?: boolean }[];
  sentences?: { text: string; plain?: boolean }[];
  parts?: Partial<TalkParts>;
}) {
  const heard = [...(options.heard ?? [])];
  const microphones: Microphone[] = [];
  const log: string[] = [];
  const sounds: { end: () => void }[] = [];
  const parts: TalkParts = {
    record: async (level) => {
      let seconds = 0;
      const mine: Microphone = {
        open: true,
        level: (loud) => {
          seconds += 0.1;
          level(loud);
        },
      };
      microphones.push(mine);
      const cancel = () => {
        mine.open = false;
      };
      const finish = () => {
        cancel();
        return new File([], "x.wav");
      };
      return {
        seconds: () => seconds,
        keepLast: () => {},
        soFar: () => new File([], "x"),
        finish,
        cancel,
      } satisfies Recording;
    },
    hear: async (_audio, over) => {
      const next = heard.shift() ?? { text: "" };
      log.push(`heard${over ? ` over "${over}"` : ""}: ${next.text}`);
      return { text: next.text, stop: next.stop ?? false };
    },
    prepare: () => {},
    meansStop: async (text) => text === "arrête",
    ask: async (text) => {
      log.push(`asked: ${text}`);
      return [1];
    },
    stopTask: async () => log.push("stopped the task"),
    spoken: async ({ sentence }) => {
      const one = options.sentences?.[sentence];
      if (!one) return null;
      return { text: one.text, ...(!one.plain && { sound: new Blob() }) };
    },
    handedOver: async () => [],
    play: ({ text }, signal, started) =>
      new Promise<boolean>((resolve) => {
        log.push(`says: ${text}`);
        const end = () => resolve(!signal.aborted);
        sounds.push({ end });
        signal.addEventListener("abort", () => {
          log.push("silent");
          end();
        });
        started({ pause: () => log.push("paused"), resume: () => log.push("resumed") } as Playing);
      }),
    canInterrupt: () => true,
    isHandsFree: () => false,
    offer: async () => null,
    readBack: async ({ piece }) => ({ text: `piece ${piece}`, sound: new Blob() }),
    readToEnd: async () => log.push("read to the end"),
    answer: async () => ({ outcome: "late", text: "", replies: [] }),
    carryOut: async (token) => {
      log.push(`did ${token}`);
      return [];
    },
    ...options.parts,
  };
  const talk = new Talk(parts);
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const speak = async (levels = Array<number>(10).fill(0.5)) => {
    for (const level of levels) microphones.at(-1)?.level(level);
    await settle();
  };
  /** Up to the moment when the bot says its first sentence. */
  const ask = async () => {
    talk.press();
    await settle();
    await speak();
    talk.release();
    await settle(2_500);
  };
  return { talk, log, microphones, sounds, settle, speak, ask };
}

const question = { text: "What is next?" };

/** A reply that is still being written. */
const writing = { spoken: () => new Promise<null>(() => {}) };

it("records only while the keys are down, sends the words at once, and shows them", async () => {
  const { talk, log, microphones, settle, speak } = setUp({ heard: [question], parts: writing });
  talk.press();
  await settle();
  await speak();
  expect(talk.state()).toMatchObject({ at: "listening" });
  talk.release();
  await settle();
  expect(microphones[0]?.open).toBe(false);
  expect(talk.state()).toEqual({ at: "ready", text: question.text });
  expect(log).toEqual(["heard: What is next?", "asked: What is next?"]);
  await settle(2_400);
  expect(talk.state()).toMatchObject({ at: "ready" });
  await settle(200);
  expect(talk.state()).toEqual({ at: "thinking", asked: question.text });
});

it("readies the answer when the keys go down, before anything was heard", async () => {
  const prepare = vi.fn();
  const { talk, log } = setUp({ parts: { prepare } });
  talk.press();
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(log).toEqual([]);
});

it("ends the task when the owner takes the words back, and only for a moment", async () => {
  for (const [after, stops] of [
    [2_000, true],
    [3_000, false],
  ] as const) {
    const { talk, log, settle, speak } = setUp({ heard: [question], parts: writing });
    talk.press();
    await settle();
    await speak();
    talk.release();
    await settle(after);
    talk.cancel();
    await settle(10_000);
    expect(log.includes("stopped the task")).toBe(stops);
    expect(talk.state()).toEqual({ at: "idle" });
  }
});

it("stops what was only just sent before it sends what the owner says instead", async () => {
  let arrive = () => {};
  const log: string[] = [];
  const { talk, settle, speak } = setUp({
    heard: [question, { text: "And tomorrow?" }],
    parts: {
      ...writing,
      ask: async (text) => {
        log.push(`asked: ${text}`);
        await new Promise<void>((resolve) => {
          arrive = resolve;
        });
        return [1];
      },
      stopTask: async () => log.push("stopped the task"),
    },
  });
  for (let turn = 0; turn < 2; turn++) {
    talk.press();
    await settle();
    await speak();
    talk.release();
    await settle();
  }
  // The first is still on its way, so a stop now would stop nothing.
  expect(log).toEqual(["asked: What is next?"]);
  arrive();
  await settle();
  expect(log).toEqual(["asked: What is next?", "stopped the task", "asked: And tomorrow?"]);
});

it("sends nothing that was cancelled before the keys went up", async () => {
  const { talk, log, microphones, settle, speak } = setUp({ heard: [question, question] });
  talk.press();
  await settle();
  await speak();
  talk.cancel();
  await settle(10_000);
  expect(microphones[0]?.open).toBe(false);
  expect(log).toEqual([]);
  expect(talk.state()).toEqual({ at: "idle" });
});

it("lets go of a microphone that came after the owner cancelled", async () => {
  let give = (_: Recording) => {};
  const cancel = vi.fn();
  const { talk, settle } = setUp({
    parts: {
      record: () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    },
  });
  talk.press();
  talk.cancel();
  give({
    seconds: () => 0,
    keepLast: () => {},
    soFar: () => new File([], "x"),
    finish: () => new File([], "x"),
    cancel,
  });
  await settle();
  expect(cancel).toHaveBeenCalled();
});

it("does not leave the microphone open when letting go of the keys was missed", async () => {
  const { talk, microphones, settle, speak } = setUp({ heard: [question] });
  talk.press();
  await settle();
  // Also after something was said.
  await speak([0.5, 0.5, ...Array<number>(61).fill(0.01)]);
  expect(microphones[0]?.open).toBe(false);
  // A second press does what letting go does.
  talk.press();
  await settle();
  await speak();
  talk.press();
  await settle();
  expect(microphones.at(-1)?.open).toBe(false);
});

it("ends the task when the model finds that other words mean stop too", async () => {
  const { talk, log, settle, speak } = setUp({ heard: [{ text: "arrête" }] });
  talk.press();
  await settle();
  await speak();
  talk.release();
  await settle(100);
  expect(log).toEqual(["heard: arrête", "stopped the task"]);
  await settle(10_000);
  expect(log).toHaveLength(2);
});

it("ends the task when the owner says stop, without sending that", async () => {
  const { log, ask } = setUp({ heard: [{ text: "Stop!", stop: true }] });
  await ask();
  expect(log).toEqual(["heard: Stop!", "stopped the task"]);
});

it("reads the sentences one after another, and falls silent at the next press", async () => {
  const sentences = [{ text: "One." }, { text: "Two." }, { text: "Three." }];
  const { talk, log, sounds, settle, ask } = setUp({ heard: [question], sentences });
  await ask();
  expect(log.at(-1)).toBe("says: One.");
  sounds[0]?.end();
  await settle();
  expect(log.at(-1)).toBe("says: Two.");
  talk.press();
  // Not a moment later: the speech ends in the same step.
  expect(log.at(-1)).toBe("silent");
  await settle();
  expect(log).not.toContain("says: Three.");
  expect(log).not.toContain("stopped the task");
  expect(talk.state().at).toBe("listening");
});

it("goes on with the bot that a reply hands over to, and asks about the actions of both", async () => {
  const offered: number[][] = [];
  const { ask, log, sounds, settle } = setUp({
    heard: [question],
    parts: {
      spoken: async ({ messageId, sentence }) =>
        sentence === 0 ? { text: `Reply ${messageId}.`, sound: new Blob() } : null,
      handedOver: async (replies) => (replies.length === 1 ? [2] : []),
      offer: async (replies) => {
        offered.push(replies);
        return null;
      },
    },
  });
  await ask();
  sounds.at(-1)?.end();
  await settle();
  sounds.at(-1)?.end();
  await settle();
  expect(log.filter((line) => line.startsWith("says"))).toEqual([
    "says: Reply 1.",
    "says: Reply 2.",
  ]);
  expect(offered).toEqual([[1, 2]]);
});

it("pauses as soon as the owner speaks over it, and what they said decides", async () => {
  const sentences = [{ text: "It is a long story." }, { text: "Two." }];
  const over = async (heard: { text: string; stop?: boolean }) => {
    const parts = setUp({ heard: [question, heard], sentences });
    await parts.ask();
    await parts.speak([0.01, 0.5]);
    expect(parts.log.at(-1)).toBe("says: It is a long story.");
    await parts.speak([0.5]);
    expect(parts.log.at(-1)).toBe("paused");
    await parts.speak([0.5, ...Array<number>(7).fill(0.01)]);
    return parts;
  };
  const stop = await over({ text: "Stop.", stop: true });
  expect(stop.log.slice(-3)).toEqual([
    'heard over "It is a long story.": Stop.',
    "silent",
    "stopped the task",
  ]);

  // Words that were not said with the keys held are never sent, whatever they are.
  const yes = await over({ text: "Yes, send it." });
  await yes.settle(60_000);
  expect(yes.log.filter((line) => line.startsWith("asked"))).toHaveLength(1);
  expect(yes.log.at(-1)).toBe("silent");
  expect(yes.microphones.every(({ open }) => !open)).toBe(true);

  // A cough, or its own voice from the loudspeaker.
  const noise = await over({ text: "" });
  expect(noise.log.at(-1)).toBe("resumed");
  expect(noise.microphones.at(-1)?.open).toBe(true);
});

it("does not listen while a voice of the system speaks, or when the owner does not want it", async () => {
  const sentences = [{ text: "One.", plain: true }];
  const plain = setUp({ heard: [question], sentences });
  await plain.ask();
  expect(plain.log.at(-1)).toBe("says: One.");
  expect(plain.microphones).toHaveLength(1);
  const unwanted = setUp({
    heard: [question],
    sentences: [{ text: "One." }],
    parts: { canInterrupt: () => false },
  });
  await unwanted.ask();
  expect(unwanted.microphones).toHaveLength(1);
});

it("says what went wrong, and only in words that are meant for the owner", async () => {
  const failing = async (error: Error) => {
    const { talk, ask } = setUp({ heard: [question], parts: { ask: () => Promise.reject(error) } });
    await ask();
    return talk.state();
  };
  expect(await failing(new TalkError("The bot is gone."))).toMatchObject({
    text: "The bot is gone.",
    problem: true,
  });
  expect(await failing(new Error("ECONNREFUSED"))).toMatchObject({ text: "That did not work." });
});

type Outcome = Awaited<ReturnType<TalkParts["answer"]>>["outcome"];

/** A bot whose reply is over and that has one action waiting. */
async function asking(outcome: Outcome, tier = "medium", play?: TalkParts["play"]) {
  const offers = [
    { click: false as const, token: "one", tier, say: ["Send", "Lunch?"], answers: ["send it"] },
  ];
  const answer = vi.fn(async () => ({ outcome, text: "Send it to Bob, no", replies: [] }));
  const made = setUp({
    heard: [question],
    parts: { offer: async () => offers.shift() ?? null, answer, ...(play && { play }) },
  });
  await made.ask();
  const hold = async () => {
    made.talk.press();
    await made.settle();
    await made.speak();
  };
  const readAll = async () => {
    for (const { end } of [0, 1].map((at) => made.sounds[at] ?? { end: () => {} })) {
      end();
      await made.settle();
      made.sounds[1]?.end();
      await made.settle();
    }
  };
  return { ...made, answer, hold, readAll };
}

it("reads an action back with the microphone off, and does it only after a held yes", async () => {
  const { talk, log, microphones, settle, hold, readAll, answer } = await asking("yes");
  expect(talk.state()).toMatchObject({ at: "asking", say: "Send Lunch?", isRead: false });
  expect(microphones).toHaveLength(1);
  await readAll();
  expect(log.slice(-3)).toEqual(["says: piece 0", "says: piece 1", "read to the end"]);
  expect(talk.state()).toMatchObject({ at: "asking", isRead: true });
  await hold();
  expect(answer).not.toHaveBeenCalled();
  talk.release();
  await settle();
  expect(answer).toHaveBeenCalledOnce();
  expect(talk.state()).toEqual({ at: "approved", say: "Send Lunch?" });
  await settle(2_400);
  expect(log).not.toContain("did one");
  await settle(200);
  expect(log.at(-1)).toBe("did one");
});

it("lets the owner take a spoken yes back", async () => {
  const { talk, log, settle, hold, readAll } = await asking("yes");
  await readAll();
  await hold();
  talk.release();
  await settle(1_000);
  talk.cancel();
  await settle(60_000);
  expect(log).not.toContain("did one");
});

it("does nothing without held keys, and stops waiting after a while", async () => {
  // Nobody pressed anything, whatever was said in the room.
  const quiet = await asking("yes");
  await quiet.readAll();
  await quiet.settle(30_000);
  expect(quiet.talk.state()).toMatchObject({ at: "over" });
  expect(quiet.microphones).toHaveLength(1);
  // A press that was never let go: nobody shows that they are there.
  const stuck = await asking("yes");
  await stuck.readAll();
  await stuck.hold();
  await stuck.speak(Array<number>(61).fill(0.01));
  // The other way: the release was missed, and a second press ended it.
  const twice = await asking("yes");
  await twice.readAll();
  await twice.hold();
  twice.talk.press();
  await twice.settle();
  for (const { answer, log } of [quiet, stuck, twice]) {
    expect(answer).not.toHaveBeenCalled();
    expect(log).not.toContain("did one");
  }
});

it("does not ask about something that could not be said aloud", async () => {
  const { talk, log } = await asking("yes", "medium", async () => false);
  expect(talk.state()).toMatchObject({ at: "over" });
  expect(log).not.toContain("read to the end");
});

it("sends what was no answer as a message", async () => {
  const { talk, log, settle, hold, readAll } = await asking("other");
  await readAll();
  await hold();
  talk.release();
  await settle();
  expect(log).toContain("asked: Send it to Bob, no");
  expect(log).not.toContain("did one");
});

/** Two loud moments and a pause, as a microphone that nobody holds open hears them. */
const said = [...Array<number>(8).fill(0.5), ...Array<number>(10).fill(0.02)];
const quiet = (seconds: number) => Array<number>(seconds * 10).fill(0.02);

it("goes on listening after each answer, until the keys are pressed again", async () => {
  const { talk, log, microphones, sounds, settle, speak } = setUp({
    // What was written down in the short pause is not used, because the owner went on.
    heard: [{ text: "What" }, question, { text: "And then?" }],
    sentences: [{ text: "Lunch." }],
    parts: { isHandsFree: () => true, canInterrupt: () => false },
  });
  talk.press();
  await settle();
  // Letting go of the keys does nothing here.
  talk.release();
  await settle();
  // A silence and a short pause in the middle of a sentence end nothing.
  await speak(quiet(3));
  await speak([0.5, 0.5, 0.5, ...quiet(0.6)]);
  expect(talk.state()).toMatchObject({ at: "listening", open: true });
  await speak(said);
  await settle(100);
  expect(log).toContain("asked: What is next?");
  expect(log).not.toContain("asked: What");
  // Nothing is heard while the bot speaks.
  expect(microphones.every(({ open }) => !open)).toBe(true);
  sounds[0]?.end();
  await settle(500);
  expect(talk.state()).toMatchObject({ at: "listening", open: true });
  await speak(said);
  await settle(100);
  expect(log).toContain("asked: And then?");
  sounds[1]?.end();
  await settle(500);
  talk.press();
  await settle(10_000);
  expect(talk.state()).toEqual({ at: "idle" });
  expect(microphones.every(({ open }) => !open)).toBe(true);
});

it("ends a conversation that nobody goes on with, and is not fooled by a loud room", async () => {
  const { talk, log, microphones, settle, speak } = setUp({
    // Until the room is known, its noise counts as a voice once.
    heard: [{ text: "" }, question],
    parts: { ...writing, isHandsFree: () => true },
  });
  talk.press();
  await settle();
  await speak(quiet(61));
  expect(talk.state()).toEqual({ at: "idle" });
  expect(microphones[0]?.open).toBe(false);
  const fan = (seconds: number) => Array<number>(seconds * 10).fill(0.25);
  talk.press();
  await settle();
  await speak(fan(5));
  await settle(500);
  await speak([...fan(3), ...Array<number>(8).fill(0.8), ...fan(1)]);
  await settle(100);
  expect(log).toContain("asked: What is next?");
});

it("takes a cough for nothing and listens on, but not for ever", async () => {
  const { talk, log, settle, speak } = setUp({ parts: { isHandsFree: () => true } });
  talk.press();
  await settle();
  for (let noise = 0; noise < 5; noise++) {
    await speak(said);
    await settle(500);
    expect(talk.state()).toMatchObject({ at: "listening" });
  }
  await speak(said);
  await settle(100);
  expect(talk.state()).toMatchObject({ at: "over" });
  await settle(5_000);
  expect(talk.state()).toEqual({ at: "idle" });
  expect(log.some((line) => line.startsWith("asked"))).toBe(false);
});

it("hears a free answer to what can be undone, and wants the keys for the rest", async () => {
  for (const [tier, isFree] of [
    ["medium", true],
    ["high", false],
  ] as const) {
    const offers = [
      { click: false as const, token: "one", tier, say: ["Send it?"], answers: ["send it"] },
    ];
    const made = setUp({
      heard: [question],
      parts: {
        isHandsFree: () => true,
        offer: async () => offers.shift() ?? null,
        answer: async () => ({ outcome: "yes", text: "Send it", replies: [] }),
      },
    });
    made.talk.press();
    await made.settle();
    await made.speak(said);
    await made.settle(100);
    expect(made.microphones).toHaveLength(1);
    made.sounds[0]?.end();
    await made.settle(500);
    expect(made.log, tier).toContain("read to the end");
    expect(made.talk.state(), tier).toMatchObject({ at: "asking", isRead: true });
    expect(made.microphones).toHaveLength(isFree ? 2 : 1);
    await made.speak(said);
    await made.settle(3_000);
    expect(made.log.includes("did one")).toBe(isFree);
  }
});

const press = (code: string, ...held: ("ctrlKey" | "altKey" | "shiftKey" | "metaKey")[]) =>
  shortcutOf({
    code,
    ...{ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    ...Object.fromEntries(held.map((name) => [name, true])),
  });

it("takes the repeats of held keys for one press", () => {
  const presses = new Presses();
  const at = [0, 1_000, 1_030, 1_060].map((now) => presses.isNew(now));
  expect(at).toEqual([true, false, false, false]);
  presses.released(1_070);
  // Those that were still on their way.
  expect([1_080, 1_100, 1_310].map((now) => presses.isNew(now))).toEqual([false, false, false]);
  expect(presses.isNew(1_330)).toBe(true);
  // Going up was missed, for example because another window took the keyboard.
  expect(presses.isNew(5_000)).toBe(true);
});

it("takes only keys that nobody types with", () => {
  expect(press("Space", "ctrlKey", "shiftKey")).toBe("Control+Shift+Space");
  expect(press("KeyD", "altKey", "metaKey")).toBe("Alt+Super+D");
  expect(press("F9")).toBe("F9");
  expect(press("KeyD")).toBeUndefined();
  expect(press("KeyD", "shiftKey")).toBeUndefined();
  expect(press("ControlLeft", "ctrlKey")).toBeUndefined();
  expect(press("Escape", "ctrlKey")).toBeUndefined();
});

it("names the keys as the owner's keyboard does, and ends when any of them goes up", () => {
  expect(keysOf("Control+Shift+Super+Space", false)).toEqual(["Ctrl", "Shift", "Win", "Space"]);
  expect(keysOf("Control+Alt+Shift+Super+D", true)).toEqual(["⌃", "⌥", "⇧", "⌘", "D"]);
  const keys = "Shift+Super+D";
  expect(endsShortcut(keys, { key: "d", code: "KeyD" })).toBe(true);
  // macOS does not say that the letter went up while ⌘ is down.
  expect(endsShortcut(keys, { key: "Meta", code: "MetaLeft" })).toBe(true);
  expect(endsShortcut(keys, { key: "Control", code: "ControlLeft" })).toBe(false);
  expect(endsShortcut(keys, { key: "a", code: "KeyA" })).toBe(false);
});

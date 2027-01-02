import { afterEach, describe, expect, it } from "vitest";
import type { Hearing } from "../src/ears.ts";
import type { JoinMeeting } from "../src/meet.ts";
import { whoIsCalled } from "../src/meetings.ts";
import { NotStartedError } from "../src/tool-source.ts";
import { type Script, start } from "./helpers.ts";

const URL_ = "https://meet.google.com/abc-defg-hij";

const tone = (seconds: number, level = 0.3) =>
  Float32Array.from({ length: seconds * 16_000 }, (_, i) => Math.sin(i / 5) * level);

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup.splice(0)) done();
});

interface Room {
  hear: (samples: Float32Array) => void;
  open: boolean;
  left: boolean;
  people?: number;
}

/** Stand-ins for the browser windows: what each bot hears and says is in the test's hands. */
async function three(speaks = true) {
  const rooms = new Map<string, Room>();
  const spoken: string[] = [];
  const words: string[] = [];
  let transcribed = 0;
  let hold: Promise<void> = Promise.resolve();
  // They join in the order they were chosen.
  const coming = ["Mira", "Nova", "Otto"];
  const join: JoinMeeting = async ({ onHeard }) => {
    const bot = coming.shift() ?? "";
    const room: Room = { hear: onHeard, open: true, left: false };
    rooms.set(bot, room);
    return {
      noticeSent: true,
      isOpen: async () => room.open,
      people: async () => room.people ?? 9,
      speak: async () => {
        spoken.push(bot);
        await hold;
      },
      leave: async () => {
        room.left = true;
      },
    };
  };
  const hearing: Hearing = {
    ready: () => true,
    transcribe: async () => {
      transcribed++;
      return words.shift() ?? "";
    },
  };
  const voices = {
    canSpeak: (voice: { kind: string }) => voice.kind !== "system",
    speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
  };
  const script: Script = async function* () {
    yield "We ship on Friday afternoon.";
  };
  const world = start(script, undefined, undefined, undefined, undefined, undefined, {
    hearing,
    join,
    onlyBotsMs: 200,
    voices,
    quietMs: 0,
  });
  cleanup.push(() => void world.meetings.close());
  const ids: string[] = [];
  for (const name of ["Mira", "Nova", "Otto"]) {
    const botId = await world.addBot(name);
    await world.api.voice.choose({ id: botId, voice: { kind: "elevenlabs", name: "v" } });
    ids.push(botId);
  }
  const [botId = "", ...alsoBotIds] = ids;
  const plan = { botId, title: "Launch", url: URL_, startsAt: Date.now(), speaks };
  await world.api.meetings.add({ ...plan, alsoBotIds });
  const rows = () => world.api.meetings.list();
  const row = async (bot: string) =>
    (await rows()).find((meeting) => meeting.botId === ids[["Mira", "Nova", "Otto"].indexOf(bot)]);
  await expect
    .poll(async () => (await rows()).filter(({ status }) => status === "live").length)
    .toBe(3);
  const lines = async (bot = "Mira") => (await row(bot))?.transcript.map(({ text }) => text) ?? [];
  /** Every guest hears the same sound, as in a real meeting. */
  const talk = async (text: string) => {
    const before = transcribed;
    words.push(text);
    for (const room of rooms.values()) {
      room.hear(tone(0.6));
      room.hear(tone(1, 0.0005));
    }
    await expect.poll(() => transcribed).toBeGreaterThan(before);
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const holdSpeech = () => {
    let release = () => {};
    hold = new Promise((resolve) => {
      release = resolve;
    });
    return () => release();
  };
  const room = (bot: string) => rooms.get(bot) as Room;
  return {
    ...world,
    plan,
    ids,
    rows,
    row,
    room,
    lines,
    talk,
    holdSpeech,
    spoken,
    transcribed: () => transcribed,
  };
}

describe("three bots in one meeting", () => {
  it("writes everything down once and answers only as the bot that was called", async () => {
    const { talk, lines, spoken, transcribed, engine } = await three();
    await talk("Ana sends the plan.");
    expect(transcribed()).toBe(1);
    await talk("Nova, when do we ship?");
    await expect.poll(() => spoken).toEqual(["Nova"]);
    await expect.poll(() => lines("Otto")).toHaveLength(3);
    expect(await lines("Mira")).toEqual(await lines("Otto"));
    expect(JSON.stringify(engine.requests[0])).toContain("other AI assistants");
  });

  it("never talks over itself, nor takes a bot's voice as somebody asking", async () => {
    const { talk, lines, spoken, holdSpeech } = await three();
    const finish = holdSpeech();
    await talk("Mira, when do we ship?");
    await expect.poll(() => spoken).toEqual(["Mira"]);
    // Mira's own words come back through the meeting, and a name is said while it talks.
    await talk("We ship on Friday afternoon.");
    await talk("Nova, you say something too.");
    finish();
    await expect.poll(() => lines()).toHaveLength(3);
    expect(spoken).toEqual(["Mira"]);
    expect((await lines()).filter((text) => text.startsWith("We ship"))).toHaveLength(1);
  });

  it("stops after three answers in a row, until a person says something else", async () => {
    const { talk, lines, spoken } = await three();
    for (const [turn, name] of ["Mira", "Nova", "Otto", "Mira"].entries()) {
      await talk(`${name}, and now you?`);
      await expect.poll(() => lines()).toHaveLength(turn < 3 ? (turn + 1) * 2 : 7);
    }
    expect(spoken).toEqual(["Mira", "Nova", "Otto"]);
    await talk("Let us move on.");
    await talk("Nova, what is left?");
    await expect.poll(() => spoken).toHaveLength(4);
  });

  it("lets one leave, and writes one set of notes when the last one is out", async () => {
    const { talk, api, row, rows, room, lines, settled, engine, ids } = await three(false);
    const { id: old = "" } =
      (await api.threads.list()).find(({ botIds }) => botIds.join() === ids[1]) ?? {};
    expect(old).not.toBe("");
    await api.messages.send({ threadId: old, text: "Something from before." });
    await expect.poll(() => engine.requests.length).toBe(1);
    const before = engine.requests.length;
    await talk("Ana sends the plan.");
    await api.meetings.leave({ id: (await row("Mira"))?.id ?? "" });
    await expect.poll(async () => (await row("Mira"))?.status, { timeout: 3000 }).toBe("ended");
    expect((await row("Nova"))?.status).toBe("live");
    expect(room("Nova").left).toBe(false);
    // Another bot listens now.
    await talk("Ben books the room.");
    await expect.poll(() => lines("Nova")).toHaveLength(2);
    expect(await lines("Mira")).toHaveLength(1);
    expect(engine.requests).toHaveLength(before);
    room("Nova").open = false;
    room("Otto").open = false;
    await expect.poll(async () => (await row("Mira"))?.threadId, { timeout: 4000 }).toBeTruthy();
    const all = await rows();
    expect(new Set(all.map(({ threadId }) => threadId)).size).toBe(1);
    // Mira was taken out, so Nova writes them, into the chat that Nova was sent from.
    const own = (await api.threads.list()).find(({ botIds }) => botIds.join() === ids[1]);
    expect(all[0]?.threadId).toBe(own?.id);
    const messages = await settled(all[0]?.threadId ?? "");
    expect(messages.at(-2)?.text).toContain("Ben books the room.");
    expect(messages.at(-2)?.text).toContain("are AI assistants");
    expect(engine.requests).toHaveLength(before + 1);
    // The model gets the transcript, and nothing that the chat said before it.
    const asked = engine.requests.at(-1)?.prompt;
    expect(asked).toContain("Ana sends the plan.");
    expect(asked).toContain("Ben books the room.");
    expect(asked).not.toContain("Something from before.");
    // Deleting one transcript deletes the copies the others hold.
    await api.meetings.remove({ id: (await row("Otto"))?.id ?? "" });
    expect(await rows()).toEqual([]);
  });

  it("leaves when only the bots are still there", async () => {
    const { room } = await three(false);
    for (const name of ["Mira", "Nova", "Otto"]) room(name).people = 3;
    await expect.poll(() => room("Mira").left && room("Otto").left, { timeout: 4000 }).toBe(true);
  });

  it("takes no fourth bot and no bot twice", async () => {
    const { api, plan, addBot, ids } = await three(false);
    const fourth = await addBot("Pia");
    await expect(api.meetings.add({ ...plan, botId: fourth })).rejects.toThrow("three");
    await expect(api.meetings.add(plan)).rejects.toThrow("already");
    const later = { ...plan, startsAt: Date.now() + 86_400_000 };
    await expect(api.meetings.add({ ...later, alsoBotIds: [plan.botId] })).rejects.toThrow("once");
    await expect(
      api.meetings.add({ ...later, alsoBotIds: [ids[1] ?? "", ids[2] ?? "", fourth] }),
    ).rejects.toThrow();
  });
});

it("picks one bot from the names that were said", () => {
  expect(whoIsCalled("Otto, ask Mira", ["Mira", "Otto"])).toBe(1);
  expect(whoIsCalled("Mira, what do you think?", ["Myra", "Mira"])).toBe(1);
  expect(whoIsCalled("Let us move on", ["Mira", "Otto"])).toBe(-1);
});

describe("a bot that attends for the owner", () => {
  async function one(brief: string, captions = false) {
    let hear: (audio: Float32Array) => void = () => {};
    let say: (speaker: string, text: string) => void = () => {};
    const words: string[] = [];
    let transcribed = 0;
    const spoken: string[] = [];
    const join: JoinMeeting = async ({ onHeard, onSaid }) => {
      hear = onHeard;
      say = onSaid ?? say;
      return {
        noticeSent: true,
        isOpen: async () => true,
        speak: async () => {},
        leave: async () => {},
      };
    };
    const world = start(
      async function* () {
        yield "Sam has finished the report.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join,
        quietMs: 0,
        hearing: {
          ready: () => true,
          transcribe: async () => {
            transcribed++;
            return words.shift() ?? "";
          },
        },
        voices: {
          canSpeak: () => true,
          speak: async (_voice: unknown, text: string) => {
            spoken.push(text);
            return { pcm: Buffer.alloc(2), rate: 24_000 };
          },
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.owner.save({ name: "Sam Rao", about: "I lead the launch." });
    await world.api.memories.add({ botId, text: "The report is for Ana." });
    await world.api.meetings.add({
      botId,
      title: "Sync",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
      brief,
    });
    await expect.poll(async () => (await world.api.meetings.list())[0]?.status).toBe("live");
    if (captions) say("Ana", "Sam, what is your update?");
    else {
      words.push("Sam, what is your update?");
      hear(tone(0.6));
      hear(tone(1, 0.0005));
      await expect.poll(() => transcribed).toBe(1);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    return Object.assign(
      world.engine.requests.map(({ system }) => system),
      {
        spoken,
        ask: async (speaker: string, text: string) => {
          const before = world.engine.requests.length;
          say(speaker, text);
          await new Promise((resolve) => setTimeout(resolve, 80));
          return world.engine.requests.length - before;
        },
      },
    );
  }

  it("answers to the owner's name from the brief and its memory, as their AI assistant", async () => {
    const [system = ""] = await one("The report is done.");
    expect(system).toContain("The report is done.");
    expect(system).toContain("The report is for Ana.");
    expect(system).toContain("I lead the launch.");
    expect(system).toContain("Never claim to be Sam Rao or a human");
  });

  it("answers what the meeting's captions say, under the speaker's name", async () => {
    const [system = ""] = await one("The report is done.", true);
    expect(system).toContain("The report is done.");
  });

  it("answers a further question from the same person without the name, and nothing else", async () => {
    const { ask } = await one("The report is done.", true);
    expect(await ask("Ben", "What did it cost?")).toBe(0);
    expect(await ask("Ana", "Thanks, that is clear.")).toBe(1);
    expect(await ask("Ana", "Can you tell me more about it?")).toBe(1);
  });

  it("lets the model greet and thank, and greets a room only once", async () => {
    const { ask } = await one("Hi!", true);
    expect(await ask("Ana", "Good morning everyone")).toBe(1);
    expect(await ask("Ben", "Hi all")).toBe(0);
    expect(await ask("Ana", "Thank you")).toBe(1);
  });

  it("answers one person who never says its name, once their sentence has ended", async () => {
    const prompts: string[] = [];
    let say: (speaker: string, text: string) => void = () => {};
    const spoken: string[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const world = start(
      async function* (request) {
        prompts.push(request.prompt);
        await held;
        yield "Noted.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            people: async () => 2,
            speak: async () => void spoken.push("x"),
            leave: async () => {},
          };
        },
        quietMs: 0,
        settleMs: 300,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.voice.choose({ id: botId, voice: { kind: "elevenlabs", name: "v" } });
    await world.api.meetings.add({
      botId,
      title: "Plans",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    // The people in the call are counted once a second.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    say("Ana", "The launch is on Tuesday");
    say("Ana", "at three in the afternoon.");
    await expect.poll(() => prompts.length, { timeout: 3000 }).toBe(1);
    // Repeating the end of it while the answer comes does not get a second one.
    say("Ana", "in the afternoon.");
    say("Ana", "at three in the afternoon, ok.");
    release();
    await expect.poll(() => spoken.length, { timeout: 3000 }).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("on Tuesday at three");
  });

  it("speaks with this computer's voice when its own gives no sound", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    const used: string[] = [];
    const world = start(
      async function* () {
        yield "All good.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async () => {},
            leave: async () => {},
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async ({ kind }) => {
            if (kind !== "system") throw new NotStartedError("The voice service refused (429).");
            used.push(kind);
            return { pcm: Buffer.alloc(2), rate: 24_000 };
          },
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.voice.choose({ id: botId, voice: { kind: "elevenlabs", name: "v" } });
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, how is it going?");
    await expect
      .poll(async () => (await row())?.transcript.map(({ text }) => text))
      .toContain("All good.");
    expect((await row())?.problem).toContain("429");
    expect(used.length).toBeGreaterThan(0);
  });

  it("sends the owner what must be acted on, and nothing for small talk", async () => {
    for (const [found, sent] of [
      ["Ship the notes by Friday.", ["From the meeting: Ship the notes by Friday."]],
      ["NOTHING", []],
    ] as const) {
      let say: (speaker: string, text: string) => void = () => {};
      let open = true;
      const told: string[] = [];
      const world = start(
        async function* ({ system }) {
          yield system.includes("must act on") ? found : "Notes.";
        },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          join: async ({ onSaid }) => {
            say = onSaid ?? say;
            return {
              noticeSent: true,
              isOpen: async () => open,
              speak: async () => {},
              leave: async () => {},
            };
          },
          hearing: { ready: () => true, transcribe: async () => "" },
          tell: async (_botId, text) => void told.push(text),
        },
      );
      cleanup.push(() => void world.meetings.close());
      const botId = await world.addBot("Mira");
      await world.api.meetings.add({
        botId,
        title: "Plan",
        url: URL_,
        startsAt: Date.now(),
        speaks: false,
      });
      const row = async () => (await world.api.meetings.list())[0];
      await expect.poll(async () => (await row())?.status).toBe("live");
      say("Ana", "We ship the notes by Friday.");
      open = false;
      await expect.poll(async () => (await row())?.status, { timeout: 20_000 }).toBe("ended");
      await expect.poll(() => told).toEqual(sent);
    }
  }, 60_000);

  it("asks to hear it again when an answer fails, instead of saying nothing", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    const said: string[] = [];
    const world = start(
      // biome-ignore lint/correctness/useYield: it fails before it has a word
      async function* () {
        throw new Error("The model is gone.");
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async () => {},
            leave: async () => {},
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async (_voice, text) => {
            said.push(text);
            return { pcm: Buffer.alloc(2), rate: 24_000 };
          },
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, how is it going?");
    await expect.poll(() => said).toContainEqual(expect.stringMatching(/lost that|slipped/));
    expect((await row())?.problem).toContain("could not answer");
  });

  it("stops talking when somebody talks over it, and hears a repeated end only once", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    let over: (speaker: string, text: string) => void = () => {};
    let finish = () => {};
    let hushed = 0;
    let spoken = 0;
    let release = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const said: string[] = [];
    const world = start(
      async function* () {
        yield "First thing to say. Second thing to say.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid, onOver }) => {
          say = onSaid ?? say;
          over = onOver ?? over;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: () => {
              spoken++;
              return new Promise<void>((resolve) => {
                finish = resolve;
              });
            },
            hush: async () => {
              hushed++;
              finish();
            },
            leave: async () => {},
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async (_voice, text) => {
            said.push(text);
            if (text.startsWith("Second")) await slow;
            return { pcm: Buffer.alloc(2), rate: 24_000 };
          },
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, how is the windows installer?");
    say("Ana", "windows installer?");
    await expect.poll(() => spoken).toBe(1);
    over("Ana", "wait, stop there");
    release();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(hushed).toBe(1);
    await expect
      .poll(async () => (await row())?.transcript.at(-1)?.text)
      .toContain("(talked over)");
    // What was still being made when it was talked over is never said.
    expect(spoken).toBe(1);
    const lines = (await row())?.transcript.map(({ text }) => text) ?? [];
    expect(lines.filter((line) => line.includes("installer"))).toHaveLength(1);
  });

  it("leaves when somebody there asks it to, after a goodbye, and the model is the handier one", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    let spoken = 0;
    let left = 0;
    const world = start(
      async function* () {
        yield "Okay, goodbye.\nLEAVE";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async () => void spoken++,
            leave: async () => void left++,
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
        },
      },
    );
    Object.assign(world.engine, { forMeetings: () => "handy" });
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    const plan = { botId, title: "Voice", url: URL_, startsAt: Date.now(), speaks: true };
    await world.api.meetings.add(plan);
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, please leave.");
    await expect.poll(async () => (await row())?.status, { timeout: 5_000 }).toBe("ended");
    expect([spoken, left]).toEqual([1, 1]);
    expect((await row())?.transcript.at(-1)?.text).toBe("Okay, goodbye.");
    expect((await row())?.problem).toContain("asked Mira to leave");
    expect(world.engine.requests[0]?.model).toBe("handy");
  });

  it("makes a sound of the model's own while it thinks, and waits while the person goes on", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    let over: (speaker: string, text: string) => void = () => {};
    const paces = new Set<unknown>();
    const heard: { text: string; rest: boolean; at: number }[] = [];
    const world = start(
      async function* ({ system }) {
        if (system?.includes("Write six different things")) {
          yield ["Hmm.", "Let me see.", "Well.", "Right.", "Okay.", "So.", "Say it again?"].join(
            "\n",
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        yield "It is twelve.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid, onOver }) => {
          say = onSaid ?? say;
          over = onOver ?? over;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async ({ pcm }) =>
              void heard.push({
                text: pcm.toString().replace(/\0+$/, ""),
                rest: pcm.at(-1) === 0,
                at: Date.now(),
              }),
            leave: async () => {},
          };
        },
        quietMs: 0,
        settleMs: null,
        thinks: true,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async (_voice, text, _signal, pace) => {
            paces.add(pace);
            return { pcm: Buffer.from(text), rate: 24_000 };
          },
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      ...{ botId, title: "Voice", url: URL_, startsAt: Date.now(), speaks: true },
    });
    const live = async () => (await world.api.meetings.list())[0]?.status;
    await expect.poll(live).toBe("live");
    await new Promise((resolve) => setTimeout(resolve, 100));
    say("Ana", "Mira, what is 15 percent of 80?");
    await expect.poll(() => heard.map(({ text }) => text), { timeout: 2_000 }).toEqual(["Hmm."]);
    // She goes on before the answer has begun, so it is held back until she is quiet.
    await new Promise((resolve) => setTimeout(resolve, 700));
    const wentOn = Date.now();
    over("Ana", "and please be quick");
    await expect.poll(() => heard.at(-1)?.text, { timeout: 4_000 }).toBe("It is twelve.");
    expect((heard.at(-1)?.at ?? 0) - wentOn).toBeGreaterThan(1_100);
    // A relaxed voice, which rests after a sentence.
    expect([...paces]).toEqual(["relaxed"]);
    expect(heard.at(-1)?.rest).toBe(true);
  });

  it("says nothing when the model finds that nothing needs saying", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    let asked = 0;
    let spoken = 0;
    const world = start(
      async function* () {
        asked++;
        yield "SKIP";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async () => void spoken++,
            leave: async () => {},
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, so the other");
    await expect.poll(() => asked).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(spoken).toBe(0);
  });

  it("starts its answer again when the person was not done, and says it once", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    const prompts: string[] = [];
    let spoken = 0;
    const world = start(
      async function* ({ prompt }, signal) {
        prompts.push(prompt);
        // The first answer is still being thought about when the rest of the sentence comes.
        if (prompts.length === 1) {
          await new Promise((_, reject) => {
            signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        yield "It is not published yet.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            speak: async () => void spoken++,
            leave: async () => {},
          };
        },
        quietMs: 0,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    say("Ana", "Mira, can you give me an update");
    await expect.poll(() => prompts.length).toBe(1);
    say("Ana", "on the windows installer?");
    await expect.poll(() => spoken).toBe(1);
    expect(prompts[1]).toContain("give me an update on the windows installer");
    expect((await row())?.problem).toBe("");
  });

  it("asks again about what it let pass, when the only person there says no more", async () => {
    let say: (speaker: string, text: string) => void = () => {};
    const prompts: string[] = [];
    let spoken = 0;
    const world = start(
      async function* ({ prompt }) {
        prompts.push(prompt);
        yield prompts.length === 1 ? "SKIP" : "Noted, notes by Friday.";
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        join: async ({ onSaid }) => {
          say = onSaid ?? say;
          return {
            noticeSent: true,
            isOpen: async () => true,
            people: async () => 2,
            speak: async () => void spoken++,
            leave: async () => {},
          };
        },
        quietMs: 0,
        skippedMs: 100,
        hearing: { ready: () => true, transcribe: async () => "" },
        voices: {
          canSpeak: () => true,
          speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
        },
      },
    );
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    await world.api.meetings.add({
      botId,
      title: "Voice",
      url: URL_,
      startsAt: Date.now(),
      speaks: true,
    });
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    // The count of people is read when the meeting is next looked at.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    say("Ana", "shape the notes by Friday and tell the");
    await expect.poll(() => spoken, { timeout: 4000 }).toBe(1);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("Do not answer SKIP");
  });

  it("without a brief does not answer for the owner", async () => {
    expect([...(await one(""))]).toEqual([]);
  });
});

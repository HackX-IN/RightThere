import { afterEach, describe, expect, it } from "vitest";
import type { Hearing } from "../src/ears.ts";
import type { JoinMeeting } from "../src/meet.ts";
import { whoIsCalled } from "../src/meetings.ts";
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
  const join: JoinMeeting = async ({ name, onHeard }) => {
    const bot = name.split(" ")[0] ?? "";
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
    await talk("Ana sends the plan.");
    await api.meetings.leave({ id: (await row("Mira"))?.id ?? "" });
    await expect.poll(async () => (await row("Mira"))?.status, { timeout: 3000 }).toBe("ended");
    expect((await row("Nova"))?.status).toBe("live");
    expect(room("Nova").left).toBe(false);
    // Another bot listens now.
    await talk("Ben books the room.");
    await expect.poll(() => lines("Nova")).toHaveLength(2);
    expect(await lines("Mira")).toHaveLength(1);
    expect(engine.requests).toHaveLength(0);
    room("Nova").open = false;
    room("Otto").open = false;
    await expect.poll(async () => (await row("Mira"))?.threadId, { timeout: 4000 }).toBeTruthy();
    const all = await rows();
    expect(new Set(all.map(({ threadId }) => threadId)).size).toBe(1);
    // Mira was taken out, so Nova writes them, into the chat that Nova was sent from.
    const own = (await api.threads.list()).find(({ botIds }) => botIds.join() === ids[1]);
    expect(all[0]?.threadId).toBe(own?.id);
    const messages = await settled(all[0]?.threadId ?? "");
    expect(messages[0]?.text).toContain("Ben books the room.");
    expect(messages[0]?.text).toContain("are AI assistants");
    expect(engine.requests).toHaveLength(1);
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
    expect(await ask("Ana", "Thanks, that is clear.")).toBe(0);
    expect(await ask("Ana", "Can you tell me more about it?")).toBe(1);
  });

  it("greets and thanks back at once, without asking a model", async () => {
    const { ask, spoken } = await one("The report is done.", true);
    expect(await ask("Ana", "Good morning everyone")).toBe(0);
    expect(await ask("Ben", "Hi all")).toBe(0);
    expect(await ask("Ana", "Thank you")).toBe(0);
    expect(spoken.filter((line) => /Ana|welcome|Happy|Any time/.test(line)).length).toBe(2);
    expect(spoken.some((line) => line.includes("Ben"))).toBe(false);
  });

  it("without a brief does not answer for the owner", async () => {
    expect([...(await one(""))]).toEqual([]);
  });
});

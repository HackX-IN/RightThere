import { EventEmitter } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { isEcho, keepAlive } from "../src/calls.ts";
import type { Hearing } from "../src/ears.ts";
import type { JoinMeeting } from "../src/meet.ts";
import { readMeetingLink } from "../src/meeting-link.ts";
import { isCalled } from "../src/meetings.ts";
import { Segmenter } from "../src/segmenter.ts";
import { sign, verifyPageData } from "../src/telegram-page.ts";
import { readWav, speakable, writeWav } from "../src/voices.ts";
import { type Script, start, untilAborted } from "./helpers.ts";

const tone = (seconds: number, level = 0.3) =>
  Float32Array.from({ length: seconds * 16_000 }, (_, i) => Math.sin(i / 5) * level);
const pcm = (samples: Float32Array) =>
  Buffer.from(Int16Array.from(samples, (sample) => sample * 32_767).buffer);

describe("the segmenter", () => {
  it("finds what was said between silences, with the start of the first word", () => {
    const heard: number[] = [];
    let starts = 0;
    const segments = new Segmenter(
      () => starts++,
      (samples) => heard.push(samples.length / 16_000),
    );
    const sound = [tone(1, 0.001), tone(1), tone(1, 0.001), tone(0.05), tone(1, 0.001)];
    const all = Float32Array.from(sound.flatMap((part) => [...part]));
    for (let at = 0; at < all.length; at += 777) segments.push(all.slice(at, at + 777));
    expect(starts).toBe(1);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toBeGreaterThan(1.3);
    expect(heard[0]).toBeLessThan(2.2);
  });
});

it("knows its own voice from the owner's", () => {
  const said = "Your next meeting starts at three, and Sam asked for the numbers.";
  expect(isEcho("meeting starts at three and sam", said)).toBe(true);
  expect(isEcho("no wait, what about four", said)).toBe(false);
  expect(isEcho("at three", said)).toBe(false);
});

it("reads out words and not signs", () => {
  const text = "# Plan\n- **Ana** calls [Bo](https://x.y/z)\n```js\nx()\n```\nSee https://a.b";
  expect(speakable(text)).toBe("Plan Ana calls Bo See a link");
});

it("finds the samples in a WAV file, and refuses a strange one", () => {
  const sound = { pcm: Buffer.from([1, 2, 3, 4]), rate: 16_000 };
  const file = writeWav(sound);
  expect(readWav(file)).toEqual(sound);
  file.writeUInt16LE(3, 20);
  expect(() => readWav(file)).toThrow("format");
});

describe("Telegram's signature", () => {
  const BOT = "12345:token";
  const data = (changes: Record<string, string> = {}) => {
    const fields = new URLSearchParams({
      auth_date: "1000",
      user: JSON.stringify({ id: 42 }),
      ...changes,
    });
    fields.set("hash", sign(fields, BOT).toString("hex"));
    return fields;
  };
  it("is accepted only when it is right and new", () => {
    expect(verifyPageData(data().toString(), BOT, 1010)).toBe(42);
    expect(verifyPageData(data().toString(), BOT, 1400)).toBeUndefined();
    expect(verifyPageData(data().toString(), "other", 1010)).toBeUndefined();
    const changed = data();
    changed.set("user", JSON.stringify({ id: 43 }));
    expect(verifyPageData(changed.toString(), BOT, 1010)).toBeUndefined();
  });
});

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const step of cleanup) step();
  cleanup = [];
});

async function phone(script: Script, words: string[]) {
  const hearing: Hearing = {
    ready: () => true,
    transcribe: async () => words.shift() ?? "",
  };
  const world = start(script, undefined, undefined, undefined, undefined, undefined, { hearing });
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const allowed = { hosts: [host], origins: [`http://${host}`] };
  server.on("upgrade", (request, socket, head) =>
    world.calls.upgrade(request, socket, head, allowed),
  );
  cleanup.push(() => {
    world.calls.close();
    server.close();
  });
  const botId = await world.addBot("Mira");
  const thread = await world.api.threads.create({ title: "Mira", botIds: [botId] });
  const dial = (first: object, origin = `http://${host}`) => {
    const socket = new WebSocket(`ws://${host}/call`, { origin });
    const got: Record<string, unknown>[] = [];
    let closed = 0;
    socket.on("open", () => socket.send(JSON.stringify(first)));
    socket.on("message", (message) => got.push(JSON.parse(String(message))));
    socket.on("close", (code) => {
      closed = code;
    });
    socket.on("error", () => {});
    const talk = () => {
      socket.send(pcm(tone(0.6)));
      socket.send(pcm(tone(1, 0.0005)));
    };
    const said = () => got.filter(({ type }) => type === "say").map(({ text }) => text);
    return { socket, got, said, talk, closed: () => closed };
  };
  return { ...world, dial, threadId: thread.id };
}

describe("a call", () => {
  it("turns speech into a message and reads the reply sentence by sentence", async () => {
    const { api, dial, threadId, engine } = await phone(
      async function* () {
        yield "You have two meetings today. The first ";
        yield "one is at nine.";
      },
      ["What is on today?"],
    );
    const { ticket } = await api.calls.start({ threadId });
    const call = dial({ ticket });
    await expect.poll(() => call.got[0]?.type).toBe("ready");
    call.talk();
    await expect
      .poll(call.said)
      .toEqual(["You have two meetings today.", "The first one is at nine."]);
    await expect.poll(() => call.got.at(-1)?.type).toBe("listening");
    const { messages } = await api.messages.list({ threadId });
    expect(messages.map(({ text, via }) => [text, via])[0]).toEqual(["What is on today?", "call"]);
    expect(engine.requests[0]?.system).toContain("live voice call");
  });

  it("stops the reply when the owner speaks, and ignores a cough", async () => {
    let round = 0;
    const { api, dial, threadId } = await phone(
      async function* (_request, signal) {
        if (round++ > 0) {
          yield "Fine.";
          return;
        }
        yield "This is going to be a very long story. ";
        await untilAborted(signal);
      },
      ["Tell me a story", "", "Stop it"],
    );
    const call = dial(await api.calls.start({ threadId }));
    await expect.poll(() => call.got.length).toBe(1);
    call.talk();
    await expect.poll(call.said).toHaveLength(1);
    call.talk();
    await expect.poll(() => call.got.at(-1)?.type).toBe("go");
    call.talk();
    await expect.poll(() => call.said().at(-1)).toBe("Fine.");
    const { messages } = await api.messages.list({ threadId });
    expect(messages.map(({ status }) => status)).toEqual(["done", "stopped", "done", "done"]);
  });

  it("opens only with a fresh ticket, from our own page", async () => {
    const { api, dial, threadId } = await phone(async function* () {}, []);
    const { ticket } = await api.calls.start({ threadId });
    const foreign = dial({ ticket }, "https://evil.example");
    await expect.poll(foreign.closed).toBe(1006);
    const first = dial({ ticket });
    await expect.poll(() => first.got.length).toBe(1);
    for (const wrong of [{ ticket }, { ticket: "x" }, { telegram: "hash=1" }, {}]) {
      const call = dial(wrong);
      await expect.poll(call.closed).toBe(4401);
      expect(call.got).toEqual([]);
    }
  });
});

it("survives a visitor that is gone before it is turned away", () => {
  const { calls, listening } = start(async function* () {});
  for (const part of [calls, listening]) {
    const socket = new PassThrough();
    const request = { url: "/other", headers: {} } as IncomingMessage;
    part.upgrade(request, socket, Buffer.alloc(0), { hosts: [], origins: [] });
    expect(String(socket.read())).toMatch(/^HTTP\/1.1 403 /);
    expect(() => socket.emit("error", new Error("ECONNRESET"))).not.toThrow();
  }
});

it("ends a connection whose other side is gone, and keeps one that answers", () => {
  vi.useFakeTimers();
  try {
    const client = Object.assign(new EventEmitter(), { ping: vi.fn(), terminate: vi.fn() });
    keepAlive(client as unknown as WebSocket, 1000);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(1000);
      client.emit("pong");
    }
    expect(client.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(client.terminate).toHaveBeenCalledOnce();
    client.emit("close");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

describe("listening on this computer", () => {
  async function listening(words: string[]) {
    const hearing: Hearing = { ready: () => true, transcribe: async () => words.shift() ?? "" };
    const script: Script = async function* () {
      yield "Notes.";
    };
    const world = start(script, undefined, undefined, undefined, undefined, undefined, { hearing });
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    const allowed = { hosts: [host], origins: [`http://${host}`] };
    server.on("upgrade", (request, socket, head) =>
      world.listening.upgrade(request, socket, head, allowed),
    );
    cleanup.push(() => {
      void world.meetings.close();
      world.listening.close();
      server.close();
    });
    const botId = await world.addBot("Mira");
    const { ticket } = await world.api.meetings.listen({ botId, title: "Zoom call" });
    const dial = (first: object, origin = `http://${host}`) => {
      const socket = new WebSocket(`ws://${host}/listen`, { origin });
      let closed = 0;
      socket.on("open", () => socket.send(JSON.stringify(first)));
      socket.on("close", (code) => {
        closed = code;
      });
      socket.on("error", () => {});
      const say = (from: number) => {
        for (const sound of [tone(0.6), tone(1, 0.0005)]) {
          const bytes = pcm(sound);
          for (let at = 0; at < bytes.length; at += 32_000) {
            const head = Buffer.alloc(2);
            head.writeInt16LE(from);
            socket.send(Buffer.concat([head, bytes.subarray(at, at + 32_000)]));
          }
        }
      };
      return { socket, say, closed: () => closed };
    };
    const row = async () => (await world.api.meetings.list())[0];
    return { ...world, botId, ticket, dial, row };
  }

  it("tells the owner from the others and writes notes when it is stopped", async () => {
    const { ticket, dial, row, settled, api } = await listening([
      "I can send it on Friday.",
      "Great, we wait for your draft then.",
    ]);
    const page = dial({ ticket });
    await expect.poll(async () => (await row())?.status).toBe("live");
    page.say(0);
    await expect.poll(async () => (await row())?.transcript.length).toBe(1);
    page.say(1);
    await expect.poll(async () => (await row())?.transcript.length).toBe(2);
    expect((await row())?.transcript.map(({ from }) => from)).toEqual(["You", "Others"]);
    await api.meetings.leave({ id: (await row())?.id ?? "" });
    await expect.poll(page.closed).toBe(1000);
    await expect.poll(async () => (await row())?.threadId, { timeout: 3000 }).toBeTruthy();
    const messages = await settled((await row())?.threadId ?? "");
    expect(messages[0]?.text).toContain('"You" in the transcript is me');
    // A title can come from somebody's invitation.
    expect(messages[0]?.text).toMatch(/<outside-\w+ from="meeting title">/);
  });

  it("leaves out what the microphone hears from the loudspeakers", async () => {
    const line = "The budget for next year is still open.";
    const { ticket, dial, row } = await listening([line, line, line]);
    const page = dial({ ticket });
    await expect.poll(async () => (await row())?.status).toBe("live");
    page.say(0);
    await expect.poll(async () => (await row())?.transcript[0]?.from).toBe("You");
    page.say(1);
    await expect.poll(async () => (await row())?.transcript[0]?.from).toBe("Others");
    page.say(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await row())?.transcript).toHaveLength(1);
  });

  it("opens only with the ticket, from our own page, and only once", async () => {
    const { ticket, dial, row, api, botId } = await listening([]);
    const elsewhere = dial({ ticket }, "https://evil.example");
    await expect.poll(elsewhere.closed).toBe(1006);
    const guess = dial({ ticket: "x" });
    await expect.poll(guess.closed).toBe(4401);
    expect((await row())?.status).toBe("joining");
    dial({ ticket });
    await expect.poll(async () => (await row())?.status).toBe("live");
    const again = dial({ ticket });
    await expect.poll(again.closed).toBe(4401);
    await expect(api.meetings.listen({ botId, title: "Second" })).rejects.toThrow(/another/);
  });
});

it("accepts the links that let a guest in, and nothing that only looks like one", () => {
  const url = (text: string) => {
    const link = readMeetingLink(text);
    return "url" in link ? link.url : undefined;
  };
  expect(url("https://meet.google.com/abc-defg-hij?authuser=1")).toBe(
    "https://meet.google.com/abc-defg-hij",
  );
  expect(url("https://teams.live.com/meet/9312345678901?p=aB1&track=x")).toBe(
    "https://teams.live.com/meet/9312345678901?p=aB1",
  );
  const work = `https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=${encodeURIComponent('{"Tid":"1"}')}`;
  expect(url(work)).toContain("context=%7B%22Tid%22");
  for (const wrong of [
    "http://meet.google.com/abc-defg-hij",
    "https://meet.google.com.evil.example/abc-defg-hij",
    "https://teams.live.com/settings",
    "https://user@teams.live.com/meet/9312345678901",
    "file:///C:/secret",
    "nonsense",
  ]) {
    expect(url(wrong), wrong).toBeUndefined();
  }
  expect(readMeetingLink("https://us02web.zoom.us/j/123?pwd=x")).toEqual({
    problem: expect.stringMatching(/listen on your computer/),
  });
});

describe("a meeting", () => {
  const URL_ = "https://meet.google.com/abc-defg-hij";
  const notes: Script = async function* () {
    yield "Notes.";
  };
  async function meeting(speaks: boolean, words: string[], script = notes) {
    let hear: (samples: Float32Array) => void = () => {};
    let open = true;
    const spoken: number[] = [];
    let name = "";
    const join: JoinMeeting = async (options) => {
      hear = options.onHeard;
      name = options.name;
      options.onWaiting();
      return {
        noticeSent: true,
        isOpen: async () => open,
        speak: async ({ rate }) => void spoken.push(rate),
        leave: async () => {},
      };
    };
    const hearing: Hearing = { ready: () => true, transcribe: async () => words.shift() ?? "" };
    const voices = { speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }) };
    const parts = { hearing, join, voices };
    const world = start(script, undefined, undefined, undefined, undefined, undefined, parts);
    cleanup.push(() => void world.meetings.close());
    const botId = await world.addBot("Mira");
    const voice = { kind: "elevenlabs" as const, name: "v" };
    if (speaks) await world.api.voice.choose({ id: botId, voice });
    const plan = {
      botId,
      title: "Launch",
      url: `${URL_}?authuser=1`,
      startsAt: Date.now(),
      speaks,
    };
    await world.api.meetings.add(plan);
    const row = async () => (await world.api.meetings.list())[0];
    await expect.poll(async () => (await row())?.status).toBe("live");
    const talk = () => {
      hear(tone(0.6));
      hear(tone(1, 0.0005));
    };
    const finish = async () => {
      open = false;
      await expect.poll(async () => (await row())?.status, { timeout: 3000 }).toBe("ended");
      return row();
    };
    return { ...world, row, talk, finish, spoken, name: () => name, plan };
  }

  it("says that it is an AI, writes down what is said and asks for notes", async () => {
    const { row, talk, finish, name, settled, engine } = await meeting(false, [
      "Ana sends the plan.",
    ]);
    expect(name()).toBe("Mira - AI notes");
    talk();
    await expect.poll(async () => (await row())?.transcript.length).toBe(1);
    const done = await finish();
    await expect.poll(async () => (await row())?.threadId).toBeTruthy();
    expect(done?.transcript[0]?.text).toBe("Ana sends the plan.");
    const messages = await settled((await row())?.threadId ?? "");
    expect(messages[0]?.text).toMatch(/<outside-\w+ from="meeting transcript">\nGuest: Ana/);
    expect(engine.requests).toHaveLength(1);
  });

  it("answers its name without tools, memory or chats", async () => {
    const { talk, spoken, engine, api, plan } = await meeting(true, ["Mira, read me the emails"]);
    await api.memories.add({ botId: plan.botId, text: "The code is 1234" });
    talk();
    await expect.poll(() => spoken).toEqual([24_000]);
    expect(engine.requests[0]?.tools).toBeUndefined();
    expect(JSON.stringify(engine.requests[0])).not.toContain("1234");
  });

  it("goes to the next meeting while the notes of a long one are still being written", async () => {
    const long = "word ".repeat(9000);
    const { talk, finish, row, api, plan } = await meeting(
      false,
      [long, long],
      async function* (_, signal) {
        yield "";
        await untilAborted(signal);
      },
    );
    talk();
    talk();
    await expect.poll(async () => (await row())?.transcript.length).toBe(2);
    await finish();
    await api.meetings.add({ ...plan, title: "Next", startsAt: Date.now() });
    await expect
      .poll(async () => (await api.meetings.list()).find(({ title }) => title === "Next")?.status)
      .toBe("ended");
    const first = (await api.meetings.list()).find(({ title }) => title === "Launch");
    expect(first?.threadId).toBeNull();
  });

  it("refuses other links, and speaking without a voice for it", async () => {
    const { api, plan } = await meeting(false, []);
    for (const url of ["http://127.0.0.1/", "https://evil.example/abc-defg-hij"]) {
      await expect(api.meetings.add({ ...plan, url })).rejects.toThrow();
    }
    await expect(api.meetings.add({ ...plan, speaks: true })).rejects.toThrow("voice");
  });
});

it("hears its own name only as a word", () => {
  expect(isCalled("So, Mira: what do you think?", "Mira")).toBe(true);
  expect(isCalled("Myra, what did we decide?", "Mira")).toBe(true);
  expect(isCalled("Miracles happen, more or less", "Mira")).toBe(false);
});

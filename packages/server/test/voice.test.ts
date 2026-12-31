import { EventEmitter } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { Hearing } from "../src/ears.ts";
import type { JoinMeeting } from "../src/meet.ts";
import { readMeetingLink } from "../src/meeting-link.ts";
import { isCalled, isEcho } from "../src/meetings.ts";
import { Segmenter } from "../src/segmenter.ts";
import { keepAlive } from "../src/socket.ts";
import type { Vault } from "../src/vault.ts";
import { readWav, speakable, Voices, writeWav } from "../src/voices.ts";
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

it("has a paid voice say Tamil when the owner set one up, and the local one otherwise", async () => {
  const local = vi.fn(async () => ({ pcm: Buffer.alloc(2), rate: 44_100 }));
  const mouth = { ready: () => true, speak: local };
  const asked: string[] = [];
  const request = (async (url: string) => {
    asked.push(url);
    return new Response(null, { status: 401 });
  }) as unknown as typeof fetch;
  const vault = (key?: string) => ({ get: () => key }) as unknown as Vault;
  const system = { kind: "system" as const, name: "" };

  await new Voices(vault(), request, mouth).speak(system, "வணக்கம்");
  await new Voices(vault("k"), request, mouth).speak(system, "Hello");
  expect([local.mock.calls.length, asked.length]).toEqual([2, 0]);

  await expect(new Voices(vault("k"), request, mouth).speak(system, "வணக்கம்")).rejects.toThrow(
    "does not accept",
  );
  expect(asked[0]).toContain("googleapis.com");
});

it("says why ElevenLabs refuses a key, and tries a new one before it is saved", async () => {
  const sent: (string | null)[] = [];
  const refusing = (detail: object) =>
    new Voices(
      { get: () => "saved" } as unknown as Vault,
      (async (_url: string, init: RequestInit) => {
        sent.push(new Headers(init.headers).get("xi-api-key"));
        return Response.json({ detail }, { status: 401 });
      }) as unknown as typeof fetch,
    );
  const list = (detail: object, key?: string) => refusing(detail).list("elevenlabs", key);
  await expect(list({ status: "missing_permissions" })).rejects.toThrow("is limited");
  await expect(list({ status: "quota_exceeded" })).rejects.toThrow("credits");
  await expect(list({ status: "invalid_api_key" }, "new")).rejects.toThrow("does not accept");
  expect(sent).toEqual(["saved", "saved", "new"]);
});

it("connects to a paid voice early, without the key", async () => {
  const fetched = vi.fn(async () => new Response(null, { status: 404 }));
  const voices = new Voices({ get: () => "k" } as unknown as Vault, fetched as never);
  voices.open({ kind: "system", name: "" });
  expect(fetched).not.toHaveBeenCalled();
  voices.open({ kind: "elevenlabs", name: "v" });
  const [address, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
  expect([address, init.method]).toEqual(["https://api.elevenlabs.io", "HEAD"]);
  expect(init).not.toHaveProperty("headers");
});

it("finds the samples in a WAV file, and refuses a strange one", () => {
  const sound = { pcm: Buffer.from([1, 2, 3, 4]), rate: 16_000 };
  const file = writeWav(sound);
  expect(readWav(file)).toEqual(sound);
  file.writeUInt16LE(3, 20);
  expect(() => readWav(file)).toThrow("format");
});

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const step of cleanup) step();
  cleanup = [];
});

it("survives a visitor that is gone before it is turned away", () => {
  const { listening } = start(async function* () {});
  for (const part of [listening]) {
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

it("accepts the links that a bot can use, and nothing that only looks like one", () => {
  const url = (text: string) => {
    const link = readMeetingLink(text);
    return "url" in link ? link.url : undefined;
  };
  expect(url("https://meet.google.com/abc-defg-hij?authuser=1")).toBe(
    "https://meet.google.com/abc-defg-hij",
  );
  for (const wrong of [
    "http://meet.google.com/abc-defg-hij",
    "https://meet.google.com.evil.example/abc-defg-hij",
    "https://teams.live.com/meet/9312345678901",
    "https://user@meet.google.com/abc-defg-hij",
    "file:///C:/secret",
    "nonsense",
  ]) {
    expect(url(wrong), wrong).toBeUndefined();
  }
  expect(readMeetingLink("https://us02web.zoom.us/j/123?pwd=x")).toEqual({
    problem: expect.stringMatching(/Google Meet only/),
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
    const voices = {
      canSpeak: (voice: { kind: string }) => voice.kind !== "system",
      speak: async () => ({ pcm: Buffer.alloc(2), rate: 24_000 }),
    };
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
    expect(name()).toBe("AI notes");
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

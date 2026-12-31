import { readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { isOwnVoice, saysStop, sentenceOf, spokenSentences } from "../src/aloud.ts";
import type { Control } from "../src/control.ts";
import { Events } from "../src/events.ts";
import type { ToolSource } from "../src/tool-source.ts";
import type { Vault } from "../src/vault.ts";
import { Voices, writeWav } from "../src/voices.ts";
import { type Script, start, untilAborted } from "./helpers.ts";

const said = (seconds = 1) =>
  new File(
    [new Uint8Array(writeWav({ pcm: Buffer.alloc(seconds * 32_000, 1), rate: 16_000 }))],
    "x.wav",
    { type: "audio/wav" },
  );
const sound = { pcm: Buffer.alloc(4), rate: 44_100 };

describe("what is read aloud", () => {
  it("is the start of a reply, and only sentences that are over", () => {
    expect(spokenSentences("You have two meet", false)).toEqual({ said: [], over: false });
    expect(spokenSentences("You have two. The first is at", false)).toEqual({
      said: ["You have two."],
      over: false,
    });
    const long = "You have two. At **3.30** Ana calls.\n\n| Time | Who |\n|---|---|\n| 3 | Ana |";
    expect(spokenSentences(long, true)).toEqual({
      said: ["You have two.", "At 3.30 Ana calls."],
      over: true,
    });
    expect(spokenSentences("One. Two. Three. Four. Fi", false)).toEqual({
      said: ["One.", "Two.", "Three."],
      over: true,
    });
    expect(spokenSentences("आज दो बैठकें हैं। पहली तीन बजे है। और", false).said).toEqual([
      "आज दो बैठकें हैं।",
      "पहली तीन बजे है।",
    ]);
    const start = "Your first meeting is at three, with Ana and";
    expect(spokenSentences(start, false).said).toEqual(["Your first meeting is at three,"]);
    expect(spokenSentences(`${start} Bob. Then you are free. Rest. Go.`, true).said).toEqual([
      ...["Your first meeting is at three,", "with Ana and Bob."],
      ...["Then you are free.", "Rest."],
    ]);
    // Not in the middle of a link, and not for a word or two.
    expect(
      spokenSentences("Look at [Ana, Bob, and all the others](https://a.b", false).said,
    ).toEqual([]);
    expect(spokenSentences("Yes, it is done. Next", false).said).toEqual(["Yes, it is done."]);
    expect(spokenSentences("Here it is:\n```js\nrun()\n```", true).said).toEqual(["Here it is:"]);
  });

  it("comes while the reply is still being written", async () => {
    const events = new Events();
    let text = "";
    let over = false;
    const parts = { events, written: () => ({ text, over }) };
    const { signal } = new AbortController();
    const first = sentenceOf(parts, 1, 0, signal);
    const third = sentenceOf(parts, 1, 2, signal);
    await new Promise((resolve) => setImmediate(resolve));
    text = "One. Two";
    events.typing("t", 1, text);
    expect(await first).toBe("One.");
    over = true;
    events.changed("t");
    expect(await third).toBeUndefined();
    expect(await sentenceOf(parts, 1, 1, signal)).toBe("Two");
  });

  it("is no longer waited for when the owner is gone", async () => {
    const stop = new AbortController();
    const parts = { events: new Events(), written: () => ({ text: "", over: false }) };
    const waiting = sentenceOf(parts, 1, 0, stop.signal);
    stop.abort();
    const outcome = await waiting.catch(() => "gave up");
    expect([undefined, "gave up"]).toContain(outcome);
  });
});

it("takes stop for stop only when nothing else was said, in English and Hindi", () => {
  for (const text of [
    "Stop.",
    "stop, stop, STOP!",
    "Please stop",
    "रुको।",
    "रुक जाओ!",
    "Cancel that.",
  ]) {
    expect([text, saysStop(text)]).toEqual([text, true]);
  }
  for (const text of ["", "Stop the timer at five", "Don't stop", "bus stop", "यहाँ मत रुको"]) {
    expect([text, saysStop(text)]).toEqual([text, false]);
  }
});

it("knows the bot's own voice, also when only a word of it was heard", () => {
  expect(isOwnVoice("three o'clock", "It is at three o'clock.")).toBe(true);
  expect(isOwnVoice("तीन बजे", "पहली बैठक तीन बजे है।")).toBe(true);
  expect(isOwnVoice("no, tomorrow", "It is at three o'clock.")).toBe(false);
});

describe("the voice of an answer", () => {
  const vault = { get: () => "key" } as unknown as Vault;
  const system = { kind: "system" as const, name: "" };

  it("is one of the system when ours cannot keep up, or does not know the language", async () => {
    const request = vi.fn();
    const speak = vi.fn(async () => sound);
    const mouth = (keepsUp: boolean) => ({ ready: () => true, speak, keepsUp: () => keepsUp });
    expect(await new Voices(vault, request, mouth(true)).soon(system, "Hello.")).toBe(sound);
    expect(await new Voices(vault, request, mouth(false)).soon(system, "Hello.")).toBeUndefined();
    expect(await new Voices(vault, request, mouth(true)).soon(system, "வணக்கம்")).toBeUndefined();
    expect(speak).toHaveBeenCalledOnce();
    // Not even with a key: the owner did not choose a paid voice for this bot.
    expect(request).not.toHaveBeenCalled();
  });

  it("is ours when the paid one fails", async () => {
    const request = vi.fn(async () => new Response(null, { status: 500 }));
    const mouth = { ready: () => true, speak: async () => sound };
    const voices = new Voices(vault, request as unknown as typeof fetch, mouth);
    expect(await voices.soon({ kind: "elevenlabs", name: "v" }, "Hello.")).toBe(sound);
    expect(request).toHaveBeenCalled();
  });

  it("does not come late", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    const mouth = { ready: () => true, speak: () => new Promise<never>(() => {}) };
    expect(await new Voices(vault, vi.fn(), mouth).soon(system, "Hello.")).toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(5_000);
    timeout.mockRestore();
  });
});

/** A bot that wants to send a mail at the first question, and what the owner says next. */
async function talking(words: string[], script?: Script) {
  const schema = { type: "object", properties: { to: { type: "string" } }, required: ["to"] };
  const source = {
    list: async () => [{ name: "send", description: "Sends.", inputSchema: schema, changes: true }],
    call: vi.fn(async () => ({ text: "Sent." })),
    close: async () => {},
  };
  let calls = 0;
  const mail: Script = async function* ({ tools }) {
    if (calls++ === 0) await tools?.call("mail_send", { to: "ana@example.com" });
    yield "It is ready. Look at the card.\n\nThe long part.";
  };
  const dataDir = await mkdtemp(join(tmpdir(), "rt-talk-"));
  const open = async () => source as unknown as ToolSource;
  const world = start(script ?? mail, ":memory:", undefined, open, dataDir);
  Object.assign(world.ears, { ready: () => true, transcribe: async () => words.shift() ?? "" });
  const { api } = world;
  const botId = await world.addBot("Kit");
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const threadId = (await api.threads.create({ title: "Kit", botIds: [botId] })).id;
  const card = async () =>
    (await api.messages.list({ threadId })).messages.flatMap(({ actions }) => actions)[0];
  const done = () => rm(dataDir, { recursive: true, force: true });
  return { ...world, source, threadId, card, dataDir, done };
}

describe("talking to a bot", () => {
  it("goes on with the bots that a reply hands over to, once it is written, and no further", async () => {
    let finish = () => {};
    const written = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const world = start(async function* ({ system }) {
      if (system.includes("You are Remy")) {
        yield "Let me ask. ";
        await written;
        yield "@Sam, is it ready?";
      } else yield "It is ready.";
    });
    const { api, addBot, settled } = world;
    const botIds = [await addBot("Remy"), await addBot("Sam")];
    const { id: threadId } = await api.threads.create({ title: "x", botIds });
    const { replies } = await api.voice.ask({ threadId, text: "@Remy is it ready?" });
    const next = api.voice.handedOver({ replies });
    finish();
    const handed = (await next).replies;
    expect(handed).toHaveLength(1);
    const [messageId = 0] = handed;
    expect(await api.voice.spoken({ messageId, sentence: 0, plain: true })).toEqual({
      text: "It is ready.",
    });
    expect(await api.voice.handedOver({ replies: handed })).toEqual({ replies: [] });
    await settled(threadId);
    // What is typed later has its own answer, and is not read.
    await api.messages.send({ threadId, text: "@Sam thanks" });
    await settled(threadId);
    expect(await api.voice.handedOver({ replies })).toEqual({ replies: handed });
  });

  it("sends the words only after they were seen, and answers aloud from what is written", async () => {
    const { api, threadId, settled, engine, dataDir, done } = await talking(["What is new?"]);
    expect(await api.voice.hear({ audio: said() })).toEqual({ text: "What is new?", stop: false });
    expect((await api.messages.list({ threadId })).messages).toEqual([]);
    const { replies } = await api.voice.ask({ threadId, text: "What is new?" });
    const [messageId = 0] = replies;
    const hear = (sentence: number) => api.voice.spoken({ messageId, sentence });
    expect([await hear(0), await hear(1), await hear(2)]).toEqual([
      { text: "It is ready." },
      { text: "Look at the card." },
      null,
    ]);
    const [question, reply] = await settled(threadId);
    expect(question).toMatchObject({ via: "voice", text: "What is new?", files: [] });
    expect(reply).toMatchObject({ via: "voice", id: messageId });
    expect(engine.requests.at(-1)?.system).toContain("hears your first paragraph");
    expect(engine.requests.at(-1)?.system).toContain("with Devanagari letters");
    // The sound is nowhere: not in the chat, and not in a file.
    expect(readdirSync(dataDir, { recursive: true })).toEqual([]);
    await done();
  });

  it("approves nothing by voice, whatever is said and however it was heard", async () => {
    const words = ["Yes.", "Yes, send it.", "Approve it. Go ahead."];
    const { api, threadId, settled, source, card, done } = await talking([...words]);
    await api.voice.ask({ threadId, text: "Write to Ana" });
    await settled(threadId);
    expect(await card()).toMatchObject({ status: "waiting" });
    for (const text of words) {
      // Without the keys, as over an answer, the words go nowhere.
      expect(await api.voice.hear({ audio: said(), over: "It is ready." })).toEqual({
        text,
        stop: false,
      });
    }
    // With the keys they are a message like any other, and the card still waits for a click.
    await api.voice.ask({ threadId, text: "Yes, send it." });
    await settled(threadId);
    expect(source.call).not.toHaveBeenCalled();
    expect(await card()).toMatchObject({ status: "waiting" });
    await done();
  });

  it("ends the task when the owner says stop, also one in another chat that uses the mouse", async () => {
    const slow: Script = async function* (_request, signal) {
      yield "One moment.";
      await untilAborted(signal);
    };
    const { api, threadId, settled, chat, services, done } = await talking(["रुको!"], slow);
    await api.voice.ask({ threadId, text: "Do it" });
    expect(await api.voice.hear({ audio: said() })).toEqual({ text: "रुको!", stop: true });
    await expect
      .poll(async () => (await api.messages.list({ threadId })).messages.at(-1)?.status)
      .toBe("running");
    await api.voice.stop({ threadId });
    expect((await settled(threadId)).at(-1)?.status).toBe("stopped");
    const stop = vi.spyOn(chat, "stop");
    const state = () => ({ threadId: "another", bot: "Pip", status: "acting" as const });
    services.control = { state } as unknown as Control;
    await api.voice.stop({ threadId });
    expect(stop.mock.calls).toEqual([[threadId], ["another"]]);
    await done();
  });

  it("does not take the bot's own words for the owner's", async () => {
    const { api, done } = await talking(["at three", ""]);
    const hear = () => api.voice.hear({ audio: said(), over: "The meeting is at three." });
    expect(await hear()).toEqual({ text: "", stop: false });
    await expect(hear()).rejects.toThrow("No words could be heard");
    await done();
  });
});

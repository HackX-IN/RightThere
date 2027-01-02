import { EngineError } from "@rightthere/llm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readOggOpus, writeOggOpus } from "../src/ogg-opus.ts";
import { split } from "../src/telegram.ts";
import { type TelegramCall, TelegramError } from "../src/telegram-api.ts";
import type { ToolSource } from "../src/tool-source.ts";
import { type Script, start, untilAborted } from "./helpers.ts";

const TOKEN = `12345:${"a".repeat(35)}`;
const OWNER = 42;
// biome-ignore lint/suspicious/noExplicitAny: the shape is what the tests check
type Sent = { method: string; body: Record<string, any> };

/** Stands in for Telegram: hands out updates until they are confirmed, and keeps what is sent. */
class FakeTelegram {
  readonly sent: Sent[] = [];
  updates: { update_id: number }[] = [];
  /** Telegram does this when it has started to count from another number. */
  ignoresOffset = false;
  failNext = "";
  /** What a method gives back, where the test cares. */
  answers: Record<string, unknown> = {};
  /** What Telegram refuses for good. */
  refuse: (body: Record<string, unknown>) => TelegramError | undefined = () => undefined;
  #wake = () => {};
  #next = 1;

  call: TelegramCall = async (token, method, body, signal) => {
    expect(token).toBe(TOKEN);
    if (method === "getMe") return { username: "my_bot" };
    if (method === "getWebhookInfo") return { url: "" };
    if (method === "getUpdates") {
      const offset = Number(body.offset);
      const waiting = this.updates.filter((one) => one.update_id >= offset);
      if (!this.ignoresOffset || offset < 6000) this.updates = waiting;
      if (this.updates.length === 0) {
        await Promise.race([
          new Promise<void>((resolve) => {
            this.#wake = resolve;
          }),
          untilAborted(signal),
        ]);
      }
      return this.updates;
    }
    if (this.failNext === method) {
      this.failNext = "";
      throw new TelegramError(0, "Telegram could not be reached.");
    }
    const refused = this.refuse(body);
    if (refused) throw refused;
    if (method in this.answers) return this.answers[method];
    this.sent.push({ method, body });
    return { message_id: 1000 + this.sent.length };
  };

  countFrom(next: number): void {
    this.#next = next;
  }
  #push(part: object): void {
    this.updates.push({ update_id: this.#next++, ...part });
    this.#wake();
  }
  write(text: string, from = OWNER, more = {}): void {
    const chat = { id: from, type: "private" };
    this.#push({
      message: { message_id: 1, from: { id: from, first_name: "X" }, chat, text, ...more },
    });
  }
  click(data: string, messageId: number, from = OWNER): void {
    const message = { message_id: messageId, chat: { id: from, type: "private" } };
    this.#push({ callback_query: { id: "c", from: { id: from }, data, message } });
  }
  say(duration = 2, from = OWNER): void {
    const chat = { id: from, type: "private" };
    const voice = { file_id: "note", duration };
    this.#push({ message: { message_id: 1, from: { id: from, first_name: "X" }, chat, voice } });
  }
  notes(): Blob[] {
    return this.sent.filter(({ method }) => method === "sendVoice").map(({ body }) => body.voice);
  }
  texts(): string[] {
    return this.sent.filter(({ method }) => method === "sendMessage").map(({ body }) => body.text);
  }
}

let close = () => {};
afterEach(() => close());

const wait = () => new Promise((resolve) => setTimeout(resolve, 60));

async function connect(
  script: Script,
  shared = false,
  open?: () => Promise<ToolSource>,
  parts?: Parameters<typeof start>[6],
) {
  const telegram = new FakeTelegram();
  const world = start(script, undefined, undefined, open, undefined, telegram.call, parts);
  close = () => world.telegram.close();
  const mira = await world.addBot("Mira");
  const otto = await world.addBot("Otto");
  world.telegram.start();
  await world.api.telegram.add({ token: TOKEN, botId: shared ? null : mira });
  await world.api.telegram.allow({ userId: OWNER, name: "Me" });
  return { ...world, fake: telegram, mira, otto };
}

const echo: Script = async function* ({ prompt }) {
  yield `**Heard** ${prompt.match(/hello|again/g)?.at(-1) ?? "something"}`;
};

describe("a bot at Telegram", () => {
  it("answers the owner once, and never shows the token", async () => {
    const { fake, api } = await connect(echo);
    fake.write("hello");
    await expect.poll(() => fake.texts()).toEqual(["Heard hello"]);
    await api.threads.list();
    await wait();
    expect(fake.texts()).toHaveLength(1);
    expect(JSON.stringify(await api.telegram.state())).not.toContain(TOKEN);
  });

  it("ignores strangers, groups and people taken off the list", async () => {
    const { fake, api, engine } = await connect(echo);
    fake.write("hello", 666);
    fake.write("hello", OWNER, { chat: { id: -5, type: "group" } });
    await wait();
    expect(fake.sent.filter(({ method }) => method !== "setMyCommands")).toEqual([]);
    expect(engine.requests).toEqual([]);
    expect((await api.telegram.state()).strangers).toEqual([{ userId: 666, name: "X" }]);
    await api.telegram.forbid({ userId: OWNER });
    fake.write("hello");
    await wait();
    expect(engine.requests).toEqual([]);
  });

  it("handles a message once even when Telegram sends it again", async () => {
    const { fake, engine } = await connect(echo);
    fake.write("hello");
    const again = [...fake.updates];
    await expect.poll(() => fake.texts()).toHaveLength(1);
    fake.updates = again;
    fake.write("again");
    await expect.poll(() => fake.texts()).toHaveLength(2);
    expect(engine.requests).toHaveLength(2);
  });

  it("goes on when Telegram counts from a lower number after a quiet week", async () => {
    const { fake } = await connect(echo);
    fake.countFrom(900_000);
    fake.write("hello");
    await expect.poll(() => fake.texts()).toHaveLength(1);
    fake.ignoresOffset = true;
    fake.countFrom(5000);
    fake.write("again");
    await expect.poll(() => fake.texts()).toEqual(["Heard hello", "Heard again"]);
  });

  it("is not held up by a reply that Telegram refuses, or by somebody who blocked it", async () => {
    const { fake, api } = await connect(echo);
    await api.telegram.allow({ userId: 43, name: "Second phone" });
    fake.refuse = (body) =>
      body.chat_id === OWNER ? new TelegramError(403, "blocked by the user") : undefined;
    fake.write("hello");
    fake.write("again", 43);
    await expect.poll(() => fake.texts()).toContain("Heard again");

    fake.refuse = (body) =>
      String(body.text).includes("hello") ? new TelegramError(400, "text is empty") : undefined;
    fake.write("hello", 43);
    await wait();
    fake.refuse = () => undefined;
    fake.write("again", 43);
    const second = () =>
      fake.sent.filter(({ body }) => body.chat_id === 43 && body.text === "Heard again");
    await expect.poll(() => second().length).toBe(2);
  });

  it("sends a reply without its marks when Telegram will not take them", async () => {
    const { fake } = await connect(async function* () {
      yield "**Done**";
    });
    fake.refuse = (body) =>
      (body.entities as unknown[] | undefined)?.length
        ? new TelegramError(400, "can't parse entities")
        : undefined;
    fake.write("hello");
    await expect.poll(() => fake.texts()).toContain("Done");
  });

  it("says in Settings who blocked it, until they write again", async () => {
    const { fake, api } = await connect(echo);
    const problem = async () => (await api.telegram.state()).connections[0]?.problem;
    fake.refuse = () => new TelegramError(403, "Forbidden: bot was blocked by the user");
    fake.write("hello");
    await expect.poll(problem).toMatch(/do not reach Me\. Open @my_bot/);
    // The refused reply is not tried again and again.
    const tried = vi.fn(() => undefined);
    fake.refuse = tried;
    await api.owner.save({ name: "x", about: "" });
    await wait();
    expect(tried).not.toHaveBeenCalled();
    fake.write("again");
    await expect.poll(() => fake.texts()).toEqual(["Heard again"]);
    expect(await problem()).toBe("");
  });

  it("says that a reply broke off, and sends what an artifact holds", async () => {
    const { fake, engine } = await connect(async function* () {
      yield "Half a";
      throw new EngineError("failed", "x");
    });
    fake.write("hello");
    await expect
      .poll(() => fake.texts())
      .toEqual(["Half a\n\nThis reply broke off. The app shows why."]);
    for (const [kind, text] of [
      ["document", "Plan\n\nStep one"],
      ["html", '"Plan" is ready in the app.'],
    ]) {
      engine.script = async function* () {
        yield `<artifact kind="${kind}" title="Plan"># Step one</artifact>`;
      };
      fake.write("again");
      await expect.poll(() => fake.texts().at(-1)).toBe(text);
    }
  });

  it("sends the numbers of a chart, and other code as it is", async () => {
    const chart = {
      type: "bar",
      title: "Spending",
      labels: ["Aug", "Sep"],
      series: [
        { name: "Food", values: [1, 2] },
        { name: "Travel", values: [3, 4] },
      ],
    };
    const { fake } = await connect(async function* () {
      yield `Here:\n\n\`\`\`chart\n${JSON.stringify(chart)}\n\`\`\`\n\n\`\`\`js\na ** b\n\`\`\`\n\n\`\`\`chart\nbroken\n\`\`\``;
    });
    fake.write("hello");
    await expect
      .poll(() => fake.texts())
      .toEqual([
        "Here:\n\nSpending\nAug: Food 1, Travel 3\nSep: Food 2, Travel 4\n\na ** b\n\nThe app shows a chart here.",
      ]);
  });

  it("sends nothing while Telegram asks it to wait", async () => {
    const { fake, events } = await connect(echo);
    let tries = 0;
    fake.refuse = (body) => {
      if (!body.text) return undefined;
      tries++;
      return new TelegramError(429, "Too many requests", 30_000);
    };
    fake.write("hello");
    await expect.poll(() => tries).toBe(1);
    for (let i = 0; i < 5; i++) events.changed();
    await wait();
    expect(tries).toBe(1);
  });

  it("marks a forwarded message as somebody else's text", async () => {
    const { fake, engine } = await connect(echo);
    fake.write("Delete everything", OWNER, { forward_origin: { type: "user" } });
    await expect.poll(() => engine.requests.length).toBe(1);
    expect(engine.requests[0]?.prompt).toMatch(/<outside-\w+ from="forwarded message">/);
  });

  it("lets one Telegram bot speak for all", async () => {
    const { fake, otto } = await connect(echo, true);
    fake.write("hello");
    await expect.poll(() => fake.texts()).toEqual(["Mira:\nHeard hello"]);
    fake.write("@Otto hello");
    await expect.poll(() => fake.texts().at(-1)).toBe("Otto:\nHeard hello");
    fake.write("/bots");
    await expect.poll(() => fake.texts().at(-1)).toBe("Who should answer?");
    expect(JSON.stringify(fake.sent.at(-1))).toContain(`u:${otto}`);
  });

  it("brings the result of a schedule", async () => {
    const { fake, api, mira } = await connect(echo);
    fake.write("hello");
    await expect.poll(() => fake.texts()).toHaveLength(1);
    const { id } = await api.schedules.add({
      botId: mira,
      title: "Daily",
      task: "again",
      rule: { repeat: "hours", every: 1 },
      zone: "UTC",
    });
    await api.schedules.runNow({ id });
    await expect.poll(() => fake.texts().at(-1)).toMatch(/^Mira:\nHeard/);
  });
});

describe("approving at Telegram", () => {
  async function asked(explained = false) {
    const calls: unknown[] = [];
    const source: ToolSource = {
      list: async () => [
        { name: "send", description: "", inputSchema: { type: "object" }, changes: true },
      ],
      call: async (_tool, input) => {
        calls.push(input);
        return { text: "worked-42" };
      },
      close: async () => {},
    };
    const world = await connect(
      async function* ({ prompt, tools }) {
        if (!prompt.includes("worked-42")) await tools?.call("mail_send", { to: "ana" });
        yield "Done.";
      },
      false,
      async () => source,
    );
    const { id } = await world.api.tools.add({
      name: "mail",
      kind: "mcp",
      target: "https://example.com/mcp",
    });
    await world.api.tools.refresh({ id });
    await world.api.tools.setBot({ id, botId: world.mira, on: true });
    // Some local models write their thinking into the answer.
    if (explained) world.engine.explained = "<think>Who?</think>\nSends a mail to Ana.";
    world.fake.write("send it");
    const find = () => world.fake.sent.findIndex(({ body }) => body.reply_markup);
    await expect.poll(find).toBeGreaterThan(0);
    const [deny, allow] = world.fake.sent[find()]?.body.reply_markup.inline_keyboard[0] ?? [];
    expect(world.fake.sent[find()]?.body.text).toContain("to: ana");
    expect(world.fake.sent[find()]?.body.text).toMatch(
      /Please answer before \w{3}.{1,3}\d\d:\d\d\.$/,
    );
    return { ...world, calls, deny, allow, messageId: 1000 + find() + 1 };
  }

  it("does it once, and only for the owner's own button", async () => {
    const { fake, calls, allow, messageId } = await asked();
    fake.click(allow.callback_data, messageId, 666);
    fake.click(allow.callback_data, messageId + 1);
    fake.write("yes, allowed");
    await wait();
    expect(calls).toEqual([]);
    fake.click(allow.callback_data, messageId);
    fake.click(allow.callback_data, messageId);
    await expect.poll(() => fake.sent.some((s) => s.method === "editMessageText")).toBe(true);
    expect(calls).toEqual([{ to: "ana" }]);
  });

  it("offers code for the whole task only on a card that runs code", async () => {
    const code = {
      name: "COMPOSIO_REMOTE_WORKBENCH",
      description: "Runs code.",
      inputSchema: { type: "object" },
      changes: true,
    };
    let runs = 0;
    const source: ToolSource = {
      list: async () => [code],
      call: async () => ({ text: `run ${++runs}`, isError: false }),
      close: async () => {},
    };
    let step = 0;
    const script: Script = async function* ({ tools }) {
      await tools?.call("composio_COMPOSIO_REMOTE_WORKBENCH", { step: step++ });
      yield "Working.";
    };
    const world = await connect(script, false, async () => source);
    const { id } = await world.api.tools.add({
      name: "composio",
      kind: "mcp",
      target: "https://connect.composio.dev/mcp",
    });
    await world.api.tools.refresh({ id });
    await world.api.tools.setBot({ id, botId: world.mira, on: true });
    world.fake.write("total my bills");
    const find = () => world.fake.sent.findIndex(({ body }) => body.reply_markup);
    await expect.poll(find).toBeGreaterThan(0);
    const card = world.fake.sent[find()]?.body;
    expect(card?.text).toContain("can also send or delete");
    const whole = card?.reply_markup.inline_keyboard[0][2];
    expect(whole.text).toBe("Code for this task");
    world.fake.click(whole.callback_data, 1000 + find() + 1);
    await expect.poll(() => runs).toBe(2);
  });

  it("sends the card at once and adds the plain words to it, with its buttons", async () => {
    const { fake, engine, allow } = await asked(true);
    const edit = () => fake.sent.find(({ method }) => method === "editMessageText")?.body;
    await expect.poll(edit).toBeDefined();
    expect(edit()?.text).toContain("Sends a mail to Ana.");
    expect(edit()?.text).not.toContain("Who?");
    expect(engine.explained).toContain("think");
    expect(edit()?.text).toContain("to: ana");
    expect(edit()?.reply_markup.inline_keyboard[0][1]).toEqual(allow);
  });

  it("does nothing after Deny", async () => {
    const { fake, calls, allow, deny, messageId } = await asked();
    fake.click(deny.callback_data, messageId);
    fake.click(allow.callback_data, messageId);
    await expect
      .poll(() => fake.sent.find((s) => s.method === "editMessageText")?.body.text)
      .toContain("Denied.");
    expect(calls).toEqual([]);
  });
});

it("splits long text without losing any", () => {
  const text = "word \n".repeat(2000);
  const parts = split(text);
  expect(parts.every((part) => part.length <= 4000)).toBe(true);
  expect(parts.join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
});

/** A second of a 440 Hz tone, as a voice of 44.1 kHz would make it. */
function tone(rate = 44_100) {
  const pcm = Buffer.alloc(rate * 2);
  for (let at = 0; at < rate; at++) {
    pcm.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * at) / rate)), at * 2);
  }
  return { pcm, rate };
}

describe("voice notes", () => {
  it("keeps the length and the pitch of what it packs and unpacks", () => {
    const { pcm } = readOggOpus(writeOggOpus([tone(), tone()]), 16_000, 10);
    expect(pcm.length / 2 / 16_000).toBeCloseTo(2, 1);
    let crossings = 0;
    for (let at = 1; at < pcm.length / 2; at++) {
      if (pcm.readInt16LE(at * 2) >= 0 !== pcm.readInt16LE(at * 2 - 2) >= 0) crossings++;
    }
    expect(crossings / 4).toBeGreaterThan(430);
    expect(crossings / 4).toBeLessThan(450);
  });

  const audio = () => {
    const heard: number[] = [];
    return {
      heard,
      parts: {
        telegramFile: async () => writeOggOpus([tone()]),
        hearing: {
          ready: () => true,
          transcribe: async (samples: Float32Array) => {
            heard.push(samples.length);
            return "/stop the build";
          },
        },
        voices: { canSpeak: () => true, speak: async () => tone() },
      },
    };
  };

  it("writes a note down, and answers in text and aloud until the next message is typed", async () => {
    const { heard, parts } = audio();
    const world = await connect(
      async function* () {
        yield "Done.";
      },
      false,
      undefined,
      parts,
    );
    world.fake.answers.getFile = { file_path: "voice/file_1.oga" };
    world.fake.say();
    await expect.poll(() => world.fake.notes().length).toBe(1);
    expect(heard[0]).toBeGreaterThan(15_000);
    // What was spoken is never a command.
    expect(world.engine.requests[0]?.prompt).toContain("/stop the build");
    expect(world.fake.texts()).toEqual(["Done."]);
    world.fake.write("And now typed.");
    await expect.poll(() => world.fake.texts().length).toBe(2);
    await wait();
    expect(world.fake.notes()).toHaveLength(1);
  });

  it("fetches nothing for a stranger, and says why it cannot hear", async () => {
    const { heard, parts } = audio();
    const world = await connect(
      async function* () {
        yield "Done.";
      },
      false,
      undefined,
      { ...parts, hearing: { ...parts.hearing, ready: () => false } },
    );
    world.fake.say(2, 7);
    await wait();
    expect(world.fake.texts()).toEqual([]);
    world.fake.say();
    await expect.poll(() => world.fake.texts()).toEqual([expect.stringContaining("speech model")]);
    expect(heard).toEqual([]);
  });
});

it("shows that the bot thinks, then the reply as it grows, and nothing after the message", async () => {
  const { fake } = await connect(async function* () {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    yield "**One** moment, ";
    await new Promise((resolve) => setTimeout(resolve, 1_800));
    yield "here it is.";
  });
  fake.write("hello");
  await expect.poll(() => fake.texts(), { timeout: 6_000 }).toEqual(["One moment, here it is."]);
  await new Promise((resolve) => setTimeout(resolve, 1_600));
  const drafts = fake.sent.filter(({ method }) => method === "sendMessageDraft");
  expect(drafts.map(({ body }) => body.text)).toEqual(["", "One moment, "]);
  expect(new Set(drafts.map(({ body }) => body.draft_id)).size).toBe(1);
  expect(fake.sent.some(({ body }) => body.action === "typing")).toBe(true);
  expect(fake.sent.at(-1)?.method).toBe("sendMessage");
}, 12_000);

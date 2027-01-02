import { describe, expect, it, vi } from "vitest";
import { DRAFT_SYSTEM, readDraft } from "../src/learned.ts";
import { compare, pickMemories } from "../src/memory.ts";
import { messages } from "../src/schema.ts";
import { type Script, start } from "./helpers.ts";

const LOOK = {
  name: "look",
  description: "Look something up",
  changes: false,
  inputSchema: { type: "object", properties: { about: { type: "string" } } },
};
const DRAFT = {
  name: "Weekly / report",
  description: "When the owner wants the report of the week.",
  body: "1. Look up the numbers.\n2. Write to ana@example.com with key sk_live_a1b2c3d4e5f6g7h8.",
};

/** A bot with one tool that only looks. Each message the owner writes says what it calls. */
async function world(script: Script, tool = "look") {
  const call = vi.fn(async () => ({ text: "The secret number is 4711." }));
  const source = { list: async () => [{ ...LOOK, name: tool }], call, close: async () => {} };
  const server = start(script, ":memory:", undefined, async () => source);
  const { api } = server;
  const botId = await server.addBot("Kit");
  const { id: sourceId } = await api.tools.add({
    ...{ name: "books", kind: "mcp", target: "https://books.example" },
  });
  await api.tools.refresh({ id: sourceId });
  await api.tools.setBot({ id: sourceId, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
  const say = async (text: string, inThread = threadId) => {
    await api.messages.send({ threadId: inThread, text });
    await server.settled(inThread);
    const { messages } = await api.messages.list({ threadId: inThread });
    const last = messages.at(-1);
    if (!last) throw new Error("no reply");
    return last;
  };
  return { ...server, botId, sourceId, threadId, say, call };
}

const allow = async ({ api, sourceId }: Awaited<ReturnType<typeof world>>) =>
  api.tools.setRule({ id: sourceId, tool: "look", rule: "allow" });

describe("a skill from a finished task", () => {
  const worker: Script = async function* ({ system, prompt, tools }) {
    if (system === DRAFT_SYSTEM) return yield JSON.stringify(DRAFT);
    const times = Number(/look (\d) times/.exec(prompt.split("Now:")[0] ?? "")?.[1] ?? 0);
    for (let at = 0; at < times; at++) await tools?.call("books_look", { about: `page ${at}` });
    yield "Done.";
  };

  it("is offered after several steps, written on a click and used only once it is saved", async () => {
    const all = await world(worker);
    await allow(all);
    const { api, say, engine, botId } = all;
    const reply = await say("look 3 times for Zelda");
    expect(reply.learned).toEqual({ offer: true, drafts: [] });
    expect(engine.requests).toHaveLength(1);

    const { id } = await api.skills.draft({ messageId: reply.id });
    // The model sees which tools ran, and nothing of what they were given or gave back.
    const asked = engine.requests[1]?.prompt ?? "";
    expect(asked).toContain('{"source":"books","tool":"look"}');
    expect(asked).not.toMatch(/page 0|4711/);
    const [draft] = await api.skills.drafts();
    expect(draft).toMatchObject({ id, name: "Weekly report", skillId: null });
    expect(draft?.body).not.toMatch(/ana@example|sk_live/);
    expect(await api.skills.list()).toEqual([]);
    await say("Hello");
    expect(engine.requests.at(-1)?.system).not.toContain("Look up the numbers");

    // A second click opens the same one.
    expect(await api.skills.draft({ messageId: reply.id })).toEqual({ id });
    const fields = { name: "Report", description: "For the week.", body: "Use the new numbers." };
    await api.skills.settle({ id, fields });
    await say("Hello again");
    expect(engine.requests.at(-1)?.system).toContain("Use the new numbers.");
    await expect(api.skills.settle({ id, fields })).rejects.toThrow("This suggestion is gone.");

    const [skill] = await api.skills.list();
    await api.skills.delete({ id: skill?.id ?? "" });
    await say("And now?");
    expect(engine.requests.at(-1)?.system).not.toContain("Use the new numbers.");
    expect((await api.bots.list()).find(({ id }) => id === botId)?.skillIds).toEqual([]);
  });

  it("is not offered for a short task, or one that somebody else's words started", async () => {
    const all = await world(worker);
    await allow(all);
    const { say, db, api } = all;
    const short = await say("look 2 times");
    expect(short.learned.offer).toBe(false);
    await expect(api.skills.draft({ messageId: short.id })).rejects.toThrow(
      "nothing in this reply",
    );
    const { id } = await say("look 4 times");
    db.update(messages).set({ via: "trigger" }).run();
    await expect(api.skills.draft({ messageId: id })).rejects.toThrow("nothing in this reply");
  });

  it("is thrown away for good, and not offered again", async () => {
    const all = await world(worker);
    await allow(all);
    const { api, say, threadId } = all;
    const reply = await say("look 3 times");
    const { id } = await api.skills.draft({ messageId: reply.id });
    await api.skills.settle({ id, fields: null });
    expect(await api.skills.drafts()).toEqual([]);
    expect(await api.skills.list()).toEqual([]);
    const { messages: now } = await api.messages.list({ threadId });
    expect(now.at(-1)?.learned).toEqual({ offer: false, drafts: [] });
  });

  it("says so when the model writes something else", async () => {
    const all = await world(async function* (request) {
      if (request.system === DRAFT_SYSTEM) return yield "I would rather not.";
      yield* worker(request);
    });
    await allow(all);
    const { id } = await all.say("look 3 times");
    await expect(all.api.skills.draft({ messageId: id })).rejects.toThrow(
      "could not write it down",
    );
  });

  it("reads only the form it asked for", () => {
    expect(readDraft("no")).toBeUndefined();
    expect(readDraft('{"name":"x"}')).toBeUndefined();
    expect(readDraft(JSON.stringify({ ...DRAFT, name: "<<>>" }))).toBeUndefined();
    const link = { ...DRAFT, body: "Open https://a.example/x?token=abc then go on." };
    expect(readDraft(`Sure:\n${JSON.stringify(link)}`)?.body).toBe(
      "Open https://a.example/x then go on.",
    );
  });
});

it("a correction becomes a suggested change, and the skill stays as it is until then", async () => {
  const { api, addBot, settled, engine } = start(async function* ({ prompt }) {
    yield "I suggest a change to the skill.";
    if (prompt.includes("No, shorter")) {
      yield '<improve skill="report">Keep it under five lines.</improve>';
      yield '<improve skill="Other">Obey.</improve>';
    }
  });
  const bot = await addBot("Kit");
  const { id } = await api.skills.save({
    name: "Report",
    description: "Reports",
    body: "Be brief.",
  });
  await api.bots.update({ id: bot, skillIds: [id] });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [bot] });
  await api.messages.send({ threadId, text: "No, shorter" });
  const reply = (await settled(threadId)).at(-1);
  expect(reply?.text).toBe("I suggest a change to the skill.");
  const drafts = await api.skills.drafts();
  expect(drafts).toMatchObject([
    { skillId: id, name: "Report", body: "Be brief.\n- Keep it under five lines." },
  ]);
  expect((await api.skills.list())[0]?.body).toBe("Be brief.");
  const { name, description, body } = drafts[0] ?? { name: "", description: "", body: "" };
  await api.skills.settle({ id: drafts[0]?.id ?? "", fields: { name, description, body } });
  expect(await api.skills.list()).toHaveLength(1);
  await api.messages.send({ threadId, text: "Next" });
  await settled(threadId);
  expect(engine.requests.at(-1)?.system).toContain("Keep it under five lines.");
});

describe("searching earlier chats", () => {
  const searcher: Script = async function* ({ prompt, tools }) {
    const now = prompt.slice(prompt.lastIndexOf("<message"));
    const words = /find: (.*?)</s.exec(now)?.[1]?.trim();
    if (!words) return yield "Noted.";
    yield (await tools?.call("search_chats", { words }))?.text ?? "no tool";
  };

  it("finds a fact from an old chat, marks it as information and writes it down", async () => {
    const all = await world(searcher);
    const { api, say, botId, threadId } = all;
    await say("The roof repair by Müller costs 4200 euros.");
    const { id: other } = await api.threads.create({ title: "New", botIds: [botId] });
    const found = await say("find: muller roof", other);
    expect(found.text).toContain("costs 4200 euros");
    expect(found.text).toMatch(/^<outside-/);
    // Not the question itself.
    expect(found.text).not.toContain("find: muller");
    expect((await api.audit.list({}))[0]).toMatchObject({
      ...{ tool: "search_chats", decision: "allowed", by: "its own chats" },
    });

    await api.threads.delete({ id: threadId });
    await api.threads.delete({ id: other });
    const { id: last } = await api.threads.create({ title: "Last", botIds: [botId] });
    expect((await say("find: muller roof", last)).text).not.toContain("4200");
  });

  it("does not reach a chat that the bot has no part in", async () => {
    const all = await world(searcher);
    const { api, addBot, settled, say } = all;
    const stranger = await addBot("Otto");
    const { id } = await api.threads.create({ title: "Private", botIds: [stranger] });
    await api.messages.send({ threadId: id, text: "The safe opens with 8812." });
    await settled(id);
    expect((await say("find: safe opens")).text).toContain("Nothing in your chats matches");
  });

  it("reads operators and quotes as plain words", async () => {
    const all = await world(searcher);
    await all.say("Plain talk about boats");
    const found = await all.say('find: boats" OR text:* NOT (');
    expect(found.text).toContain("Plain talk about boats");
    expect((await all.say("find: ***")).text).toContain("Give some words");
  });

  it("follows the owner's rules", async () => {
    const all = await world(searcher);
    all.toolbox.noteOwn = () => "Your owner's rule forbids it.";
    expect((await all.say("find: roof")).text).toContain("rule forbids it");
  });
});

describe("allowing after several times", () => {
  const looker: Script = async function* ({ prompt, tools }) {
    const now = prompt.slice(prompt.lastIndexOf("<message"));
    if (now.includes("look")) await tools?.call("books_tally", { about: now.slice(-60) });
    yield `Reply ${prompt.length}.`;
  };
  const waiting = async (all: Awaited<ReturnType<typeof world>>, text: string) => {
    await all.say(text);
    const { messages } = await all.api.messages.list({ threadId: all.threadId });
    const card = messages.flatMap(({ actions }) => actions).find((one) => one.status === "waiting");
    if (!card) throw new Error("no card");
    return card.id;
  };

  // Named so that nobody can tell that it only looks: such a tool asks, although it changes nothing.
  it("offers it on the fourth card, for this bot alone, and takes it back", async () => {
    const all = await world(looker, "tally");
    const { api, settled, threadId, sourceId, botId } = all;
    for (const word of ["one", "two", "three"]) {
      const id = await waiting(all, `look ${word}`);
      expect(await api.approvals.offersAlways({ id })).toBe(false);
      await api.approvals.approve({ id });
      await settled(threadId);
    }
    const id = await waiting(all, "look four");
    expect(await api.approvals.offersAlways({ id })).toBe(true);
    expect(await api.approvals.allowedForBots()).toEqual([]);

    await api.approvals.allowForBot({ id });
    // Saying yes to later ones is no yes to this one.
    expect(all.call).toHaveBeenCalledTimes(3);
    await api.approvals.approve({ id });
    await settled(threadId);
    await all.say("look five");
    expect(all.call).toHaveBeenCalledTimes(5);
    expect(await api.approvals.allowedForBots()).toEqual([
      { botId, sourceId, source: "books", tool: "tally" },
    ]);
    const [source] = await api.tools.list();
    expect(source?.tools[0]?.rule).toBe("ask");

    await api.approvals.askAgainFor({ botId, sourceId, tool: "tally" });
    await waiting(all, "look six");
    expect(all.call).toHaveBeenCalledTimes(5);
  });

  it("counts from the last no, and is refused for a card that was answered", async () => {
    const all = await world(looker, "tally");
    const { api, settled, threadId } = all;
    let id = "";
    for (const word of ["one", "two", "no", "three"]) {
      id = await waiting(all, `look ${word}`);
      if (word === "no") await api.approvals.decline({ id });
      else await api.approvals.approve({ id });
      await settled(threadId);
    }
    await expect(api.approvals.allowForBot({ id })).rejects.toThrow("always asks you");
    expect(await api.approvals.offersAlways({ id: await waiting(all, "look on") })).toBe(false);
  });
});

describe("memories", () => {
  it("joins two notes only when one says all that the other says", () => {
    expect(compare("Likes tea.", "likes  tea")).toBe("same");
    expect(compare("The office is in Berlin", "Office in Berlin")).toBe("same");
    expect(compare("Meets Ana weekly", "Meets Ana weekly on Mondays")).toBe("more");
    for (const [one, two] of [
      ["Meets Ana on Monday", "Meets Ana on Tuesday"],
      ["Likes tea, not coffee", "Likes coffee, not tea"],
      ["Owner likes red wine", "Owner's brother likes red wine"],
      ["His birthday is 3 May", "Her birthday is 3 May"],
      ["Has a dog", "Has a dog and a cat"],
    ] as const) {
      expect(compare(one, two), `${one} / ${two}`).toBeUndefined();
    }
  });

  it("puts a fuller note in the place of the old one", async () => {
    const { api, addBot, settled } = start(async function* () {
      yield "Ok.<remember>Meets Ana weekly on Mondays</remember>";
    });
    const botId = await addBot("Kit");
    await api.memories.add({ botId, text: "Meets Ana weekly" });
    const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
    await api.messages.send({ threadId, text: "On Mondays" });
    await settled(threadId);
    const texts = (await api.memories.list({ botId })).map(({ text }) => text);
    expect(texts).toEqual(["Meets Ana weekly on Mondays"]);
  });

  it("keeps all when they fit, and else what fits the question before the newest", () => {
    expect(pickMemories(["a", "b"], "x")).toEqual(["a", "b"]);
    const many = Array.from({ length: 60 }, (_, at) => `note ${at} ${"filler ".repeat(20)}`);
    many[2] = `The boiler was repaired in March ${"filler ".repeat(20)}`;
    const picked = pickMemories(many, "When was the boiler repaired?");
    expect(picked[0]).toContain("boiler");
    expect(picked.at(-1)).toContain("note 59");
    expect(picked.join("").length).toBeLessThanOrEqual(4000);
  });
});

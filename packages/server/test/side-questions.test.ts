import { expect, it, vi } from "vitest";
import { type Script, start } from "./helpers.ts";

const say = (text: string): Script =>
  async function* () {
    yield text;
  };

async function setUp(script: Script) {
  const world = start(script);
  const { id: botId } = await world.api.bots.create({
    name: "Kit",
    engine: "fake",
    model: "sonnet",
  });
  await world.api.bots.setPermission({ id: botId, permission: "auto" });
  const { id: threadId } = await world.api.threads.create({ title: "New chat", botIds: [botId] });
  const title = async () =>
    (await world.api.threads.list()).find(({ id }) => id === threadId)?.title;
  const ask = async (text: string) => {
    await world.api.messages.send({ threadId, text });
    await world.settled(threadId);
  };
  return { ...world, threadId, title, ask };
}

it("names a chat by what it is about, and again when its first message changes", async () => {
  const { api, engine, threadId, title, ask, settled } = await setUp(say("Sure."));
  engine.named = '"Trip to Lisbon."\n';
  await ask("so um I was thinking about flying somewhere in May");
  await vi.waitFor(async () => expect(await title()).toBe("Trip to Lisbon"));
  const [first] = (await api.messages.list({ threadId })).messages;
  engine.named = "A cake for Ana";
  await api.messages.edit({ id: first?.id ?? 0, text: "How do I bake a cake for Ana?" });
  await settled(threadId);
  await vi.waitFor(async () => expect(await title()).toBe("A cake for Ana"));
  engine.named = "Something else";
  await ask("And for how long?");
  expect(await title()).toBe("A cake for Ana");
});

it("keeps the first words when the model writes no name, and never replaces the owner's", async () => {
  const { api, engine, threadId, title, ask } = await setUp(say("Sure."));
  engine.named = "Of course! Here is what I would do about it:\n1. Book the flight";
  await ask("Plan my week");
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(await title()).toBe("Plan my week");
  await api.threads.rename({ id: threadId, title: "Mine" });
  engine.named = "Weekly plan";
  await ask("More");
  expect(await title()).toBe("Mine");
});

it("understands a stop in a language that no list has, only while something goes on", async () => {
  let end = () => {};
  const { api, chat, engine, threadId } = await setUp(async function* () {
    await new Promise<void>((resolve) => {
      end = resolve;
    });
    yield "Done.";
  });
  const asked: string[] = [];
  engine.meansStop = (prompt) => {
    asked.push(prompt);
    return prompt.includes("arrête") ? "Yes." : "no";
  };
  expect(await chat.meansStop(threadId, "arrête")).toBe(false);
  await api.messages.send({ threadId, text: "Work" });
  await vi.waitFor(() => expect(engine.requests).toHaveLength(1));
  expect(asked).toEqual([]);
  expect(await chat.meansStop(threadId, "arrête tout")).toBe(true);
  expect(await chat.meansStop(threadId, "stop the timer")).toBe(false);
  expect(await chat.meansStop(threadId, "arrête one two three four five six")).toBe(false);
  expect(asked).toHaveLength(2);
  engine.meansStop = () => {
    throw new Error("busy");
  };
  expect(await chat.meansStop(threadId, "arrête")).toBe(false);
  end();
});

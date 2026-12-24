import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EngineError } from "@rightthere/llm";
import { expect, it } from "vitest";
import { type Script, start, untilAborted } from "./helpers.ts";

const say = (text: string): Script =>
  async function* () {
    yield text;
  };
const speaker = (system: string) => /^You are (.+?), one of/.exec(system)?.[1] ?? "";

it("answers with the role, memory and skills, and keeps the history", async () => {
  const { api, engine, addBot, settled } = start(say("Hello."));
  const bot = await addBot("Remy", "Speak like a chef.");
  const skill = await api.skills.save({
    name: "Menus",
    description: "For menus",
    body: "Use fish.",
  });
  await api.bots.update({ id: bot, skillIds: [skill.id] });
  await api.memories.add({ botId: bot, text: "Owner hates onions" });
  const thread = await api.threads.create({ title: "Dinner", botIds: [bot] });
  await api.messages.send({ threadId: thread.id, text: "First" });
  await settled(thread.id);
  await api.messages.send({ threadId: thread.id, text: "Second" });
  const messages = await settled(thread.id);

  expect(messages.map(({ text }) => text)).toEqual(["First", "Hello.", "Second", "Hello."]);
  for (const part of ["Speak like a chef.", "Owner hates onions", "Use fish."]) {
    expect(engine.requests[1]?.system).toContain(part);
  }
  expect(engine.requests[1]?.prompt).toMatch(/First[\s\S]*Hello\.[\s\S]*Second/);
});

it("saves memories and artifacts, and shows neither block in the text", async () => {
  const { api, addBot, settled } = start(
    say('Noted.<remember>Tea</remember><artifact kind="table" title="T">a,b</artifact>'),
  );
  const bot = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [bot] });
  await api.messages.send({ threadId, text: "a" });
  expect((await settled(threadId))[1]?.text).toBe("Noted.");
  await api.messages.send({ threadId, text: "b" });
  await settled(threadId);
  expect((await api.memories.list({ botId: bot })).map(({ text }) => text)).toEqual(["Tea"]);
  expect((await api.artifacts.list({ threadId }))[0]).toMatchObject({ title: "T", content: "a,b" });
});

it("lets bots hand over in a group, and stops them after 6 replies", async () => {
  let count = 0;
  const { api, addBot, settled } = start(async function* ({ system }) {
    yield `${++count} @${speaker(system) === "Ana" ? "Ben" : "Ana"}`;
  });
  const botIds = [await addBot("Ana"), await addBot("Ben")];
  const { id: threadId } = await api.threads.create({ title: "Team", botIds });
  await api.messages.send({ threadId, text: "@Ben start" });
  const replies = (await settled(threadId)).slice(1);
  expect(replies.map(({ authorName }) => authorName)).toEqual([
    "Ben",
    "Ana",
    "Ben",
    "Ana",
    "Ben",
    "Ana",
  ]);
});

it("ends a loop early when a bot repeats itself", async () => {
  const { api, addBot, settled } = start(say("Over to you @Ana @Ben"));
  const botIds = [await addBot("Ana"), await addBot("Ben")];
  const { id: threadId } = await api.threads.create({ title: "Team", botIds });
  await api.messages.send({ threadId, text: "go" });
  expect(await settled(threadId)).toHaveLength(4);
});

it("reports a provider failure, and can try again", async () => {
  // biome-ignore lint/correctness/useYield: it fails before it says anything.
  const { api, engine, addBot, settled } = start(async function* () {
    throw new EngineError("usage_limit", "secret detail");
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "a" });
  const failed = (await settled(threadId))[1];
  expect(failed).toMatchObject({ status: "failed", error: "usage_limit" });
  engine.script = say("Back.");
  await api.messages.retry({ id: failed?.id ?? 0 });
  expect((await settled(threadId))[1]).toMatchObject({
    status: "done",
    text: "Back.",
    error: null,
  });
});

it("stops a running reply and keeps what was said", async () => {
  const { api, addBot, settled } = start(async function* (_, signal) {
    yield "Half";
    await untilAborted(signal);
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "a" });
  await new Promise((resolve) => setTimeout(resolve, 30));
  await api.messages.stop({});
  expect((await settled(threadId))[1]).toMatchObject({ status: "stopped", text: "Half" });
});

it("summarises a long chat and stops sending the old part", async () => {
  const { api, engine, addBot, settled } = start(async function* ({ system }) {
    yield system.startsWith("You summarise") ? "SUMMARY" : "ok";
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  for (const letter of ["A", "B", "C"]) {
    await api.messages.send({ threadId, text: letter.repeat(25_000) });
    await settled(threadId);
  }
  await expect.poll(async () => (await api.threads.list())[0]?.summary).toBe("SUMMARY");
  await api.messages.send({ threadId, text: "next" });
  await settled(threadId);
  const last = engine.requests.at(-1)?.prompt ?? "";
  expect(last).toContain("SUMMARY");
  expect(last).not.toContain("AAAA");
});

it("continues several bots after a restart", async () => {
  const folder = mkdtempSync(join(tmpdir(), "rightthere-test-"));
  const path = join(folder, "test.db");
  try {
    const before = start(async function* (_, signal) {
      yield "Lost";
      await untilAborted(signal);
    }, path);
    const threadIds: string[] = [];
    for (const name of ["Ana", "Ben", "Cy", "Dee"]) {
      const botIds = [await before.addBot(name)];
      const thread = await before.api.threads.create({ title: name, botIds });
      await before.api.messages.send({ threadId: thread.id, text: "hi" });
      threadIds.push(thread.id);
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    await before.chat.close();
    before.db.$client.close();

    const after = start(say("Back."), path);
    after.chat.resume();
    for (const threadId of threadIds) {
      expect((await after.settled(threadId))[1]).toMatchObject({ status: "done", text: "Back." });
    }
    await after.chat.close();
    after.db.$client.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it("gives up on a reply that was running in two crashes", async () => {
  const { api, db, chat, addBot, settled } = start(say("ok"));
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "a" });
  await settled(threadId);
  db.$client.exec("update messages set status = 'running', attempts = 2 where author = 'bot'");
  chat.resume();
  expect((await settled(threadId))[1]).toMatchObject({ status: "failed", error: "interrupted" });
});

it("remembers a reply that was only an artifact", async () => {
  const { api, engine, addBot, settled } = start(
    say('<artifact kind="table" title="T">a,b</artifact>'),
  );
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "make it" });
  await settled(threadId);
  await api.messages.send({ threadId, text: "add a row" });
  await settled(threadId);
  expect(engine.requests[1]?.prompt).toContain("a,b");
});

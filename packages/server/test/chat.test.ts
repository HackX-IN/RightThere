import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EngineError } from "@rightthere/llm";
import { expect, it } from "vitest";
import { READY_SKILLS } from "../../web/src/skills/ready-skills.ts";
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
  for (const part of ["Speak like a chef.", "Use fish."]) {
    expect(engine.requests[1]?.system).toContain(part);
  }
  // Beside the question and not in the instructions, which a provider can then reuse.
  expect(engine.requests[1]?.prompt).toContain("Owner hates onions");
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

it("does not wait for the summary, and stopping a reply does not lose it", async () => {
  let finish = () => {};
  const { api, chat, engine, addBot, settled } = start(async function* ({ system }) {
    if (!system.startsWith("You summarise")) yield "ok";
    else {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      yield "SUMMARY";
    }
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  for (const letter of ["A", "B", "C"]) {
    await api.messages.send({ threadId, text: letter.repeat(25_000) });
    await settled(threadId);
  }
  await expect.poll(() => engine.requests.at(-1)?.system).toMatch(/^You summarise/);
  await api.messages.send({ threadId, text: "quick question" });
  expect((await settled(threadId)).at(-1)).toMatchObject({ status: "done", text: "ok" });
  chat.stop(threadId);
  finish();
  await expect.poll(async () => (await api.threads.list())[0]?.summary).toBe("SUMMARY");
});

it("leaves out the oldest messages when no summary can be made", async () => {
  const { api, engine, addBot, settled } = start(async function* ({ system }) {
    if (system.startsWith("You summarise")) throw new Error("no");
    yield "ok";
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  for (const letter of ["A", "B", "C", "D", "E"]) {
    await api.messages.send({ threadId, text: letter.repeat(30_000) });
    await settled(threadId);
  }
  const last = engine.requests.findLast(({ system }) => !system.startsWith("You summarise"));
  expect(last?.prompt.length).toBeLessThan(125_000);
  expect(last?.prompt).toContain("Older messages are left out");
  expect(last?.prompt).not.toContain("AAAA");
  expect(last?.prompt).toContain("EEEE");
});

it("sends only the newest version of an artifact", async () => {
  let version = 0;
  const { api, engine, addBot, settled } = start(async function* () {
    yield `<artifact kind="document" title="Plan">draft ${++version}</artifact>`;
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  for (const text of ["make it", "change it", "again"]) {
    await api.messages.send({ threadId, text });
    await settled(threadId);
  }
  expect(engine.requests[2]?.prompt).toContain("draft 2");
  expect(engine.requests[2]?.prompt).not.toContain("draft 1");
});

it("tells the bots that the owner cut a reply short", async () => {
  const { api, engine, addBot, settled } = start(async function* (_, signal) {
    yield "Half";
    await untilAborted(signal);
  });
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "a" });
  await expect.poll(() => engine.requests.length).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await api.messages.stop({});
  await settled(threadId);
  engine.script = say("ok");
  await api.messages.send({ threadId, text: "b" });
  await settled(threadId);
  expect(engine.requests[1]?.prompt).toMatch(/Half\s+\[The owner stopped this reply here\.\]/);
});

it("reports an empty answer instead of showing an empty bubble", async () => {
  const { api, engine, addBot, settled } = start(async function* () {});
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  await api.messages.send({ threadId, text: "a" });
  const failed = (await settled(threadId))[1];
  expect(failed).toMatchObject({ status: "failed", error: expect.stringContaining("empty") });
  engine.script = say("<remember>Likes tea</remember>");
  await api.messages.retry({ id: failed?.id ?? 0 });
  expect((await settled(threadId))[1]).toMatchObject({ status: "done", text: "Noted." });
});

it("limits handovers when bots call several others at once", async () => {
  const names = ["Ana", "Ben", "Cy", "Dee", "Eve"];
  let count = 0;
  const { api, addBot, settled } = start(async function* () {
    yield `${++count} ${names.map((name) => `@${name}`).join(" ")}`;
  });
  const botIds = [];
  for (const name of names) botIds.push(await addBot(name));
  const { id: threadId } = await api.threads.create({ title: "Team", botIds });
  await api.messages.send({ threadId, text: "@Ana go" });
  // The owner's message, the reply to it, and 12 handovers.
  expect(await settled(threadId)).toHaveLength(14);
});

/** A bot whose first reply asks for these mails to be sent. Later replies only talk. */
async function mailer(recipients: string[], then?: Script) {
  const schema = { type: "object", properties: { to: { type: "string" } }, required: ["to"] };
  const sent: unknown[] = [];
  let first = true;
  const world = start(
    async function* (request, signal) {
      if (first) {
        first = false;
        for (const to of recipients) await request.tools?.call("mail_send", { to });
        if (then) yield* then(request, signal);
      }
      yield "Reply.";
    },
    ":memory:",
    undefined,
    async () => ({
      list: async () => [
        { name: "send", description: "Sends.", inputSchema: schema, changes: true },
      ],
      call: async (_, { to }) => {
        sent.push(to);
        return { text: `Sent to ${to}.` };
      },
      close: async () => {},
    }),
  );
  const { api } = world;
  const botId = await world.addBot("Kit");
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
  await api.messages.send({ threadId, text: "Send them" });
  const actions = async () => (await world.settled(threadId)).flatMap((one) => one.actions);
  return { ...world, threadId, sent, actions };
}

it("goes on with what was approved after the owner declines the rest", async () => {
  const { api, engine, actions, settled, threadId } = await mailer(["ann", "bob"]);
  const [ann, bob] = await actions();
  await api.approvals.approve({ id: ann?.id ?? "" });
  expect(await settled(threadId)).toHaveLength(2);
  await api.approvals.decline({ id: bob?.id ?? "" });
  expect(await settled(threadId)).toHaveLength(3);
  expect(engine.requests.at(-1)?.prompt).toContain("Sent to ann.");
  expect(engine.requests.at(-1)?.prompt).toContain("was declined by the owner");
});

it("goes on with what was approved when the rest runs out, also after a restart", async () => {
  const { api, chat, db, actions, settled, threadId } = await mailer(["ann", "bob"]);
  const [ann] = await actions();
  await api.approvals.approve({ id: ann?.id ?? "" });
  expect(await settled(threadId)).toHaveLength(2);
  db.$client.exec("update approvals set expires_at = 1 where status = 'waiting'");
  chat.resume();
  await expect.poll(async () => (await settled(threadId)).length, { timeout: 4000 }).toBe(3);
});

it("tells the next reply what was already done in one that failed", async () => {
  let fail = () => {};
  const { api, engine, sent, settled, threadId } = await mailer(["ann"], async function* () {
    await new Promise<void>((resolve) => {
      fail = resolve;
    });
    throw new EngineError("failed", "x");
  });
  const first = async () => (await api.messages.list({ threadId })).messages[1]?.actions[0];
  await expect.poll(first).toBeDefined();
  await api.approvals.approve({ id: (await first())?.id ?? "" });
  fail();
  const messages = await settled(threadId);
  expect(messages.map(({ status }) => status)).toEqual(["done", "failed", "done"]);
  expect(engine.requests.at(-1)?.prompt).toContain("Sent to ann.");
  expect(sent).toEqual(["ann"]);
});

it("stops a bot that keeps calling tools", async () => {
  const { api, engine, settled, threadId } = await mailer([]);
  await settled(threadId);
  const answers: string[] = [];
  engine.script = async function* ({ tools }) {
    for (let i = 0; i < 61; i++) answers.push((await tools?.call("mail_none", {}))?.text ?? "");
    yield "Done.";
  };
  await api.messages.send({ threadId, text: "again" });
  await settled(threadId);
  expect(answers[59]).toContain("no such tool");
  expect(answers[60]).toContain("too many tools");
});

it("shows a failure in our own words, but never a provider's", async () => {
  const { api, engine, addBot, settled } = start(say("ok"));
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  for (const [forOwner, error] of [
    [true, "It is busy."],
    [false, "failed"],
  ] as const) {
    // biome-ignore lint/correctness/useYield: it fails before it says anything.
    engine.script = async function* () {
      throw new EngineError("failed", "It is busy.", forOwner);
    };
    await api.messages.send({ threadId, text: "a" });
    expect((await settled(threadId)).at(-1)).toMatchObject({ status: "failed", error });
  }
});

it("shows what a reply saved to memory, that it was undone, and that the memory is full", async () => {
  const { api, engine, db, addBot, settled } = start(
    say("Ok. <remember>Likes tea</remember><remember>likes tea.</remember>"),
  );
  const botId = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [botId] });
  await api.messages.send({ threadId, text: "a" });
  const saved = (await settled(threadId))[1]?.memories;
  expect(saved).toEqual([{ id: expect.any(String), text: "Likes tea", state: "saved" }]);
  await api.memories.delete({ id: saved?.[0]?.id ?? "" });
  expect((await settled(threadId))[1]?.memories[0]?.state).toBe("removed");

  const add = db.$client.prepare("insert into memories (id, bot_id, text) values (?, ?, ?)");
  for (let i = 0; i < 200; i++) add.run(crypto.randomUUID(), botId, `Fact ${i}`);
  engine.script = say("<remember>Has a cat</remember>");
  await api.messages.send({ threadId, text: "b" });
  const last = (await settled(threadId)).at(-1);
  expect(last?.memories).toEqual([{ id: null, text: "Has a cat", state: "full" }]);
  expect(last?.text).toContain("memory is full");
  expect(engine.requests.at(-1)?.system).toContain("Your memory is full");
});

it("counts the tokens of work that is no message", async () => {
  const { api, chat, addBot } = start(say("ok"));
  const botId = await addBot("Remy");
  await chat.quick(botId, "s", "p", AbortSignal.timeout(1000));
  const usage = await api.usage.get({ days: 7, offset: 0 });
  expect(usage.bots).toEqual([{ id: botId, name: "Remy", replies: 0, tokens: 2 }]);
});

it("keeps the names that prompts use for the owner and the app", async () => {
  const { addBot } = start(say("ok"));
  await expect(addBot("RightThere")).rejects.toThrow();
  await expect(addBot("owner")).rejects.toThrow();
});

it("uses the zone that the app reports before the one of a schedule", async () => {
  const { api, engine, addBot, settled } = start(say("ok"));
  const botId = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [botId] });
  await api.schedules.add({
    botId,
    title: "t",
    task: "t",
    rule: { repeat: "hours", every: 1 },
    zone: "Asia/Dubai",
  });
  await api.messages.send({ threadId, text: "a" });
  await settled(threadId);
  expect(engine.requests.at(-1)?.prompt).toContain("Asia/Dubai");
  await api.owner.setZone({ zone: "Europe/Berlin" });
  await expect(api.owner.setZone({ zone: "Mars/Base" })).rejects.toThrow();
  await api.messages.send({ threadId, text: "b" });
  await settled(threadId);
  expect(engine.requests.at(-1)?.prompt).toContain("Europe/Berlin");
});

it("lets a bot with many skills open the one it needs", async () => {
  const answers: string[] = [];
  const { api, engine, addBot, settled } = start(async function* ({ tools }) {
    for (const name of ["Proofreading", "Secret"]) {
      answers.push((await tools?.call("read_skill", { name }))?.text ?? "no tool");
    }
    yield "ok";
  });
  const botId = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [botId] });
  const ids = [];
  // Saving each one also proves that the app accepts it.
  for (const { name, description, body } of READY_SKILLS) {
    ids.push((await api.skills.save({ name, description, body })).id);
  }
  await api.skills.save({ name: "Secret", description: "Of another bot", body: "hidden" });
  const proofreading = READY_SKILLS.find(({ name }) => name === "Proofreading");

  await api.bots.update({ id: botId, skillIds: ids.slice(0, 1) });
  await api.messages.send({ threadId, text: "a" });
  await settled(threadId);
  expect(engine.requests[0]?.system).toContain(READY_SKILLS[0]?.body);
  expect(engine.requests[0]?.tools).toBeUndefined();

  await api.bots.update({ id: botId, skillIds: ids });
  answers.length = 0;
  await api.messages.send({ threadId, text: "b" });
  await settled(threadId);
  const { system = "", tools } = engine.requests[1] ?? {};
  expect(system).toContain(proofreading?.description);
  expect(system).not.toContain(proofreading?.body);
  expect(tools?.specs.map(({ name }) => name)).toEqual(["read_skill", "search_chats", "read_more"]);
  expect(answers[0]).toBe(proofreading?.body);
  expect(answers[1]).toMatch(/^You have only these skills/);
});

it("tells a bot how to offer an app that is missing", async () => {
  const { api, addBot, engine, settled } = start(say("Hello."));
  const thread = await api.threads.create({ title: "Kit", botIds: [await addBot("Kit")] });
  await api.messages.send({ threadId: thread.id, text: "Sum up my mail" });
  await settled(thread.id);
  expect(engine.requests.at(-1)?.system).toContain("(#connect-composio)");
});

it("writes the last reply again and lets the owner change their last message", async () => {
  let turn = 0;
  const { api, addBot, settled } = start(async function* () {
    yield `reply ${++turn}`;
  });
  const botId = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [botId] });
  const all = async () => (await api.messages.list({ threadId })).messages;
  await api.messages.send({ threadId, text: "one" });
  await settled(threadId);
  const [, first] = await all();
  await api.messages.retry({ id: first?.id ?? 0 });
  await settled(threadId);
  expect((await all()).map(({ text }) => text)).toEqual(["one", "reply 2"]);
  await api.messages.send({ threadId, text: "two" });
  await settled(threadId);
  const [mine, , asked] = await all();
  await expect(api.messages.edit({ id: mine?.id ?? 0, text: "no" })).rejects.toThrow(
    "last message",
  );
  await api.messages.edit({ id: asked?.id ?? 0, text: "three" });
  await settled(threadId);
  expect((await all()).map(({ text }) => text)).toEqual(["one", "reply 2", "three", "reply 4"]);
});

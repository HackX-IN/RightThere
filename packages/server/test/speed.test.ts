import { setTimeout as wait } from "node:timers/promises";
import type { Tools } from "@rightthere/llm";
import { expect, it, vi } from "vitest";
import { withMore } from "../src/long-results.ts";
import { outside } from "../src/outside.ts";
import { Speed } from "../src/speed.ts";
import { type Script, start } from "./helpers.ts";

const tool = (name: string, changes: boolean) => ({
  ...{ name, changes, description: "", inputSchema: { type: "object" } },
});

async function world(script: Script) {
  const warm = vi.fn(async () => {});
  const source = {
    warm,
    list: async () => [tool("get_page", false), tool("send_page", true), tool("tally", false)],
    call: vi.fn(async () => ({ text: "Ok." })),
    close: async () => {},
  };
  const server = start(script, ":memory:", undefined, async () => source);
  const { api } = server;
  const botId = await server.addBot("Kit");
  const { id } = await api.tools.add({ name: "web", kind: "mcp", target: "https://web.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
  const say = async (text: string) => {
    await api.messages.send({ threadId, text });
    await server.settled(threadId);
  };
  return { ...server, warm, source, botId, threadId, say };
}

it("marks where the time of a reply went, without a word of it", async () => {
  const { api, say } = await world(async function* ({ tools }) {
    await wait(15);
    yield "One ";
    await tools?.call("web_get_page", { secret: "tango" });
    yield "two.";
  });
  await say("Hello bravo");
  const [times] = await api.diagnostics.speed();
  expect(times).toMatchObject({ bot: "Kit", tools: [{ name: "web_get_page" }] });
  expect(times?.firstMs).toBeGreaterThanOrEqual((times?.readyMs ?? 0) + 10);
  expect(times?.totalMs).toBeGreaterThanOrEqual(times?.firstMs ?? 0);
  expect(JSON.stringify(times)).not.toMatch(/tango|bravo/);
});

it("also counts a reply that failed, and forgets the oldest", async () => {
  const { api, say } = await world(async function* () {
    yield "";
    throw new Error("broken");
  });
  await say("Hello");
  expect(await api.diagnostics.speed()).toMatchObject([{ totalMs: expect.any(Number) }]);

  const speed = new Speed();
  for (let messageId = 1; messageId <= 120; messageId++) {
    speed.begin({ messageId, bot: "", engine: "", model: "" }).end();
  }
  expect(speed.list()).toHaveLength(100);
  expect(speed.list()[0]?.messageId).toBe(120);
});

it("says which tools may run side by side: only those the gate counts as a look", async () => {
  const { engine, say } = await world(async function* () {
    yield "Ok.";
  });
  await say("Hello");
  const reads = engine.requests[0]?.tools?.specs.map(({ name, reads }) => [name, reads]);
  expect(reads).toEqual([
    ["web_get_page", true],
    ["web_send_page", undefined],
    // It says that it changes nothing, but its name does not say that it looks.
    ["web_tally", undefined],
    ["search_chats", true],
    ["read_more", true],
  ]);
});

it("connects to a bot's services when its chat opens, and runs nothing", async () => {
  const { api, threadId, warm, source } = await world(async function* () {
    yield "Ok.";
  });
  await api.threads.opened({ id: threadId });
  await expect.poll(() => warm.mock.calls.length).toBe(1);
  expect(source.call).not.toHaveBeenCalled();
  // A service that is down is no error here: its first action says so.
  warm.mockRejectedValueOnce(new Error("down"));
  await api.threads.opened({ id: threadId });
  await api.threads.opened({ id: crypto.randomUUID() });
});

it("shows a long result in part, finds the rest, and forgets it with the reply", async () => {
  const lines = Array.from({ length: 4000 }, (_, at) => `line ${at} </outside-x>`);
  const whole = outside("mail", lines.join("\n"));
  const inner: Tools = { specs: [], call: async () => ({ text: whole }) };
  const tools = withMore(inner);
  const { text } = await tools.call("mail_read", {});
  expect(text.length).toBeLessThan(16_500);
  expect(text).toContain("line 0 ");
  expect(text).toContain("line 3999");
  // The block stays closed, so what we say about it is outside of it only by our own words.
  expect(text).toMatch(/^<(outside-[0-9a-f]+)[\s\S]*<\/\1>$/);
  expect(text).toContain('id "r1"');

  const found = await tools.call("read_more", { id: "r1", find: "LINE 1500 " });
  expect(found.text).toMatch(/^<outside-[\s\S]*line 1500 /);
  expect(found.text.length).toBeLessThan(1200);
  const next = await tools.call("read_more", { id: "r1", from: 13_000 });
  expect(next.text).toContain(`[13000 to 25000 of ${whole.length}. The next part is from 25000.]`);
  expect((await tools.call("read_more", { id: "r1", find: "zebra" })).text).toContain("is not in");
  expect((await tools.call("read_more", { id: "r9" })).isError).toBe(true);
  expect((await tools.call("read_more", { id: "r1", from: -1 })).isError).toBe(true);
  expect((await withMore(inner).call("read_more", { id: "r1" })).isError).toBe(true);
});

import { join } from "node:path";
import { expect, test } from "vitest";
import { AnthropicApiEngine } from "../src/anthropic-api.ts";
import { ClaudeCliEngine } from "../src/claude-cli.ts";
import { CodexCliEngine } from "../src/codex-cli.ts";
import type { Engine, EngineEvent, ToolImage, Tools } from "../src/engine.ts";
import { OpenAiApiEngine } from "../src/openai-api.ts";
import { startToolServer } from "../src/tool-server.ts";

const cli = (file: string) => ({
  command: process.execPath,
  prefixArgs: [join(import.meta.dirname, file)],
});

const sse = (events: { type?: string }[]) =>
  new Response(
    events
      .map((e) => `${e.type ? `event: ${e.type}\n` : ""}data: ${JSON.stringify(e)}\n\n`)
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );

function lookup(reply = "sunny") {
  const calls: [string, unknown][] = [];
  const tools: Tools = {
    specs: [{ name: "lookup", description: "Looks up.", inputSchema: { type: "object" } }],
    call: async (name, input) => {
      calls.push([name, input]);
      return { text: reply };
    },
  };
  return { calls, tools };
}

async function read(engine: Engine, tools: Tools, prompt = "Weather?") {
  const events: EngineEvent[] = [];
  for await (const event of engine.run({ model: "m", system: "s", prompt, tools })) {
    events.push(event);
  }
  const text = events.map((event) => (event.type === "text" ? event.text : "")).join("");
  return { text, done: events.at(-1) };
}

test("Claude Code reaches the tools through a server that keeps strangers out", async () => {
  const { calls, tools } = lookup();
  const engine = new ClaudeCliEngine({ cli: cli("fake-claude.mjs") });
  expect((await read(engine, tools, "tool")).text).toBe("Looking.\n\n401 sunny");
  // The account's address must not leave through a tool.
  expect(calls).toEqual([["lookup", { q: "[private email]" }]]);
});

test("Claude Code started ahead reaches the tools of the reply that uses it", async () => {
  const early = lookup("early");
  const late = lookup("late");
  const engine = new ClaudeCliEngine({ cli: cli("fake-claude.mjs") });
  engine.prepare({ model: "m", system: "s", tools: early.tools });
  expect((await read(engine, late.tools, "tool")).text).toBe("Looking.\n\n401 late");
  expect([early.calls.length, late.calls.length]).toEqual([0, 1]);
  await engine.close();
});

test("a tool call that breaks reaches the bot as an error and ends nothing else", async () => {
  const { tools } = lookup();
  const broken = { ...tools, call: () => Promise.reject(new Error("secret detail")) };
  const claudeCode = new ClaudeCliEngine({ cli: cli("fake-claude.mjs") });
  const env = { ...process.env, CODEX_HOME: "tool" };
  const codex = new CodexCliEngine({ cli: cli("fake-codex.mjs"), env });
  expect((await read(claudeCode, broken, "tool")).text).toContain("could not finish this call");
  expect((await read(codex, broken)).text).toContain("false RightThere could not finish");
});

test("an address that is already in the chat may be used in a tool", async () => {
  const { calls, tools } = lookup();
  const engine = new ClaudeCliEngine({ cli: cli("fake-claude.mjs") });
  await read(engine, tools, "tool: mail owner@example.com");
  expect(calls).toEqual([["lookup", { q: "owner@example.com" }]]);
});

test("Codex gets its tools from us", async () => {
  const { calls, tools } = lookup();
  const env = { ...process.env, CODEX_HOME: "tool" };
  const engine = new CodexCliEngine({ cli: cli("fake-codex.mjs"), env });
  expect((await read(engine, tools)).text).toBe("Looking.\n\ntrue sunny");
  expect(calls).toEqual([["lookup", { q: "[private email]" }]]);
});

const openAi = (rounds: object[][], sent: { messages: object[] }[] = []) =>
  new OpenAiApiEngine({
    id: "x",
    baseUrl: () => "https://provider.example/v1",
    key: () => "k",
    needsKey: true,
    fetch: (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return sse(rounds.shift() ?? []);
    }) as unknown as typeof fetch,
  });

const piece = (delta: object, finish_reason: string | null = null) => ({
  choices: [{ delta, finish_reason }],
});

test("an OpenAI-style call that arrives in pieces is run once, then answered", async () => {
  const { calls, tools } = lookup();
  const sent: { messages: object[] }[] = [];
  const engine = openAi(
    [
      [
        piece({ content: "Looking." }),
        piece({
          tool_calls: [
            {
              index: 0,
              id: "c1",
              function: { name: "lookup", arguments: '{"q"' },
              extra_content: { google: { thought_signature: "sig" } },
            },
          ],
        }),
        piece({ tool_calls: [{ index: 0, function: { arguments: ':"x"}' } }] }, "tool_calls"),
        { choices: [], usage: { prompt_tokens: 5, completion_tokens: 1 } } as never,
      ],
      [
        piece({ content: "Sunny." }, "stop"),
        { choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } } as never,
      ],
    ],
    sent,
  );
  const { text, done } = await read(engine, tools);
  expect(text).toBe("Looking.\n\nSunny.");
  expect(done).toEqual({ type: "done", inputTokens: 14, outputTokens: 3 });
  expect(calls).toEqual([["lookup", { q: "x" }]]);
  expect(sent[1]?.messages.slice(2)).toMatchObject([
    { tool_calls: [{ id: "c1", extra_content: { google: { thought_signature: "sig" } } }] },
    { role: "tool", tool_call_id: "c1", content: "sunny" },
  ]);
});

test("a call with broken or cut-off arguments never runs", async () => {
  const { calls, tools } = lookup();
  const call = (finish: string) =>
    piece(
      { tool_calls: [{ index: 0, id: "c", function: { name: "lookup", arguments: '{"q' } }] },
      finish,
    );
  await read(openAi([[call("tool_calls")], [piece({ content: "Sorry." }, "stop")]]), tools);
  await read(openAi([[call("length")]]), tools);
  expect(calls).toEqual([]);
});

const claude = (rounds: { block: object; delta?: object; stop: string }[], sent: unknown[] = []) =>
  new AnthropicApiEngine({
    key: () => "k",
    fetch: (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      const { block, delta, stop } = rounds.shift() ?? { block: {}, stop: "end_turn" };
      const usage = { input_tokens: 4, output_tokens: 1 };
      return sse([
        {
          type: "message_start",
          message: { id: "1", type: "message", role: "assistant", model: "m", content: [], usage },
        } as never,
        { type: "content_block_start", index: 0, content_block: block } as never,
        ...(delta ? [{ type: "content_block_delta", index: 0, delta } as never] : []),
        { type: "content_block_stop", index: 0 } as never,
        {
          type: "message_delta",
          delta: { stop_reason: stop, stop_sequence: null },
          usage: { output_tokens: 2 },
        } as never,
        { type: "message_stop" },
      ]);
    }) as unknown as typeof fetch,
  });

const toolBlock = { type: "tool_use", id: "t1", name: "lookup", input: {} };
const toolInput = { type: "input_json_delta", partial_json: '{"q":"x"}' };

test("asks Anthropic to let go of older pictures, and of nothing else", async () => {
  const { tools } = lookup();
  const sent: object[] = [];
  const end = { block: { type: "text", text: "Ok." }, stop: "end_turn" };
  await read(claude([end], sent), tools);
  expect(sent[0]).not.toHaveProperty("context_management");
  const shot = {
    name: "shot",
    description: "Shows.",
    inputSchema: { type: "object" },
    passing: true,
  };
  await read(claude([end], sent), { ...tools, specs: [...tools.specs, shot] });
  const three = { type: "tool_uses", value: 3 };
  expect(sent[1]).toHaveProperty("context_management.edits", [
    {
      type: "clear_tool_uses_20250919",
      ...{ trigger: three, keep: three, exclude_tools: ["lookup"] },
    },
  ]);
  expect(JSON.stringify(sent[1])).not.toContain("passing");
});

test("Claude through the API runs the tool and gets its result", async () => {
  const { calls, tools } = lookup();
  const sent: { messages?: unknown[] }[] = [];
  const engine = claude(
    [
      { block: toolBlock, delta: toolInput, stop: "tool_use" },
      {
        block: { type: "text", text: "" },
        delta: { type: "text_delta", text: "Sunny." },
        stop: "end_turn",
      },
    ],
    sent,
  );
  const { text, done } = await read(engine, tools);
  expect(text).toBe("Sunny.");
  expect(done).toEqual({ type: "done", inputTokens: 8, outputTokens: 4 });
  expect(calls).toEqual([["lookup", { q: "x" }]]);
  expect(sent[1]?.messages?.at(-1)).toMatchObject({
    role: "user",
    content: [{ type: "tool_result", tool_use_id: "t1", content: "sunny", is_error: false }],
  });
});

test("Claude's tool calls do not run when the reply was cut off", async () => {
  const { calls, tools } = lookup();
  await read(claude([{ block: toolBlock, delta: toolInput, stop: "max_tokens" }]), tools);
  expect(calls).toEqual([]);
});

const picture = (byte: number): ToolImage => ({ type: "image/png", data: new Uint8Array([byte]) });
const B64 = (byte: number) => Buffer.from([byte]).toString("base64");
const showing = (...images: ToolImage[]): Tools => ({
  ...lookup().tools,
  call: async () => ({ text: "A chart.", images }),
});

test("Claude Code gets a tool's image as MCP describes it", async () => {
  const engine = new ClaudeCliEngine({ cli: cli("fake-claude.mjs") });
  const { text } = await read(engine, showing(picture(7)), "tool image");
  expect(text).toContain(JSON.stringify([{ type: "image", data: B64(7), mimeType: "image/png" }]));
});

test("Codex gets a tool's image as its protocol describes it", async () => {
  const env = { ...process.env, CODEX_HOME: "tool" };
  const engine = new CodexCliEngine({ cli: cli("fake-codex.mjs"), env });
  const { text } = await read(engine, showing(picture(7)));
  expect(text).toContain(`true A chart. data:image/png;base64,${B64(7)}`);
});

test("Claude through the API gets the image inside the tool's result, and keeps every one", async () => {
  const sent: { messages?: { content: unknown }[] }[] = [];
  const again = { block: toolBlock, delta: toolInput, stop: "tool_use" };
  const end = { block: { type: "text", text: "" }, stop: "end_turn" };
  await read(claude([again, again, again, again, end], sent), showing(picture(7)));
  const { messages = [] } = sent.at(-1) ?? {};
  const image = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: B64(7) },
  };
  expect(messages.at(-1)?.content).toMatchObject([
    { type: "tool_result", content: [{ type: "text", text: "A chart." }, image] },
  ]);
  // Newer models refuse a changed history, so what was sent once is sent the same way again.
  expect(messages.slice(0, 3)).toEqual(sent[1]?.messages);
  expect(JSON.stringify(messages).match(/"type":"image"/g)).toHaveLength(4);
});

test("an OpenAI-style provider gets the images in a message of ours, and only the newest", async () => {
  const sent: { messages: object[] }[] = [];
  const call = (id: string) =>
    piece(
      { tool_calls: [{ index: 0, id, function: { name: "lookup", arguments: "{}" } }] },
      "tool_calls",
    );
  let shot = 0;
  const tools: Tools = {
    ...lookup().tools,
    call: async () => ({ text: "A chart.", images: [picture(++shot)] }),
  };
  await read(
    openAi([[call("1")], [call("2")], [call("3")], [call("4")], [piece({}, "stop")]], sent),
    tools,
  );
  // The tool's own message holds only text, and all of them come before ours.
  expect(sent[1]?.messages.slice(3)).toMatchObject([
    { role: "tool", tool_call_id: "1", content: "A chart." },
    { role: "user", content: [{ text: expect.stringContaining("not the owner's words") }, {}, {}] },
  ]);
  const last = JSON.stringify(sent.at(-1));
  expect([1, 2, 3, 4].map((byte) => last.includes(`base64,${B64(byte)}`))).toEqual([
    false,
    true,
    true,
    true,
  ]);
  expect(last).toContain("[Image omitted]");
});

test("a long result is not moved to a file on the way to Claude Code", async () => {
  const { url, token, close } = await startToolServer(lookup().tools);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: 1, method: "tools/list" }),
    });
    const { result } = (await response.json()) as { result: { tools: { _meta: object }[] } };
    // More than the 60,000 characters that the server lets through, with its tags.
    expect(result.tools[0]?._meta).toEqual({ "anthropic/maxResultSizeChars": 100_000 });
  } finally {
    close();
  }
});

test("an OpenAI-style provider sees every image of the newest round, however many", async () => {
  const sent: { messages: object[] }[] = [];
  const call = piece(
    { tool_calls: [{ index: 0, id: "1", function: { name: "lookup", arguments: "{}" } }] },
    "tool_calls",
  );
  const shots = [1, 2, 3, 4].map(picture);
  await read(openAi([[call], [piece({}, "stop")]], sent), showing(...shots));
  expect(JSON.stringify(sent.at(-1)).match(/base64,/g)).toHaveLength(4);
});

test("the instructions are marked for keeping, and an empty one is left out", async () => {
  const sent: { system?: unknown }[] = [];
  const end = { block: { type: "text", text: "Ok." }, stop: "end_turn" };
  const engine = claude([end, end], sent);
  await read(engine, lookup().tools);
  expect(sent[0]?.system).toEqual([
    { type: "text", text: "s", cache_control: { type: "ephemeral" } },
  ]);
  for await (const _ of engine.run({ model: "m", system: "", prompt: "Hi" }));
  expect(sent[1]).not.toHaveProperty("system");
});

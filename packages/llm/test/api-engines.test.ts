import { expect, test } from "vitest";
import { AnthropicApiEngine } from "../src/anthropic-api.ts";
import type { Attachment, EngineEvent } from "../src/engine.ts";
import { OpenAiApiEngine, type OpenAiApiOptions } from "../src/openai-api.ts";

const KEY = "sk-secret-123";
const request = { model: "m1", system: "Be kind.", prompt: "Hi" };

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
const fake = (handler: Handler) =>
  ((input: string | URL | Request, init: RequestInit = {}) =>
    Promise.resolve(handler(String(input), init))) as typeof fetch;

const stream = (...lines: unknown[]) =>
  new Response(lines.map((line) => `data: ${JSON.stringify(line)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const openAi = (handler: Handler, options: Partial<OpenAiApiOptions> = {}) =>
  new OpenAiApiEngine({
    id: "test",
    baseUrl: () => "https://provider.example/v1/",
    key: () => KEY,
    needsKey: true,
    fetch: fake(handler),
    ...options,
  });

async function all(events: AsyncIterable<EngineEvent>) {
  const list: EngineEvent[] = [];
  for await (const event of events) list.push(event);
  return list;
}

const hangs: Handler = (_, init) =>
  new Promise((_resolve, reject) =>
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
  );

test("streams an OpenAI-style reply with its usage", async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const engine = openAi((url, init) => {
    sent = { url, init };
    return stream(
      { choices: [{ delta: { content: "Hel" } }] },
      { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } },
    );
  });
  expect(await all(engine.run(request))).toEqual([
    { type: "text", text: "Hel" },
    { type: "text", text: "lo" },
    { type: "done", inputTokens: 5, outputTokens: 2 },
  ]);
  expect(sent?.url).toBe("https://provider.example/v1/chat/completions");
  expect(sent?.init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
  // Following a redirect could hand the key to another server.
  expect(sent?.init.redirect).toBe("error");
});

test("a reply that is cut off is a failure, not a short answer", async () => {
  const engine = openAi(() => stream({ choices: [{ delta: { content: "Hel" } }] }));
  await expect(all(engine.run(request))).rejects.toMatchObject({ code: "failed" });
});

test.each([
  [401, "signed_out"],
  [402, "usage_limit"],
  [429, "usage_limit"],
  [500, "failed"],
])("status %i becomes %s and never repeats what the provider said", async (status, code) => {
  const engine = openAi(() => new Response(`bad key ${KEY}`, { status }));
  const failure = await all(engine.run(request)).catch((error) => error);
  expect(failure).toMatchObject({ code });
  expect(failure.message).not.toContain(KEY);
});

test("sends nothing without a key or an address", async () => {
  const never: Handler = () => {
    throw new Error("a request was sent");
  };
  for (const missing of [{ key: () => undefined }, { baseUrl: () => undefined }]) {
    const engine = openAi(never, missing);
    expect(await engine.status()).toEqual({ state: "signed_out" });
    await expect(all(engine.run(request))).rejects.toMatchObject({ code: "signed_out" });
  }
});

test("a refused key counts as not connected, also when Gemini answers 400", async () => {
  for (const status of [400, 401]) {
    const engine = openAi(() => new Response("", { status }));
    expect(await engine.status()).toEqual({ state: "signed_out" });
  }
});

test("lists chat models only, with Gemini's prefix removed", async () => {
  const engine = openAi(() =>
    Response.json({
      data: [{ id: "models/gem" }, { id: "text-embedding-1" }, { id: "a/b", name: "Bee" }, 7],
    }),
  );
  expect(await engine.models()).toEqual([
    { id: "a/b", label: "Bee" },
    { id: "gem", label: "gem" },
  ]);
});

test("stops when the provider goes quiet, and when the owner stops it", async () => {
  await expect(all(openAi(hangs, { idleTimeoutMs: 50 }).run(request))).rejects.toMatchObject({
    code: "timeout",
  });
  const signal = AbortSignal.timeout(50);
  await expect(all(openAi(hangs).run(request, signal))).rejects.toMatchObject({
    name: "TimeoutError",
  });
});

const anthropic = (handler: Handler, key: string | undefined = KEY) =>
  new AnthropicApiEngine({ key: () => key, fetch: fake(handler) });

const events = (stopReason: string) =>
  new Response(
    [
      {
        type: "message_start",
        message: {
          id: "1",
          type: "message",
          role: "assistant",
          model: "m1",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 0 },
        },
      },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: stopReason, stop_sequence: null },
        usage: { output_tokens: 3 },
      },
      { type: "message_stop" },
    ]
      .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );

test("streams a Claude reply from Anthropic's own address only", async () => {
  let url = "";
  const engine = anthropic((to) => {
    url = to;
    return events("end_turn");
  });
  expect(await all(engine.run(request))).toEqual([
    { type: "text", text: "Hello" },
    { type: "done", inputTokens: 7, outputTokens: 3 },
  ]);
  expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
});

test("a refusal by Claude is a failure", async () => {
  await expect(all(anthropic(() => events("refusal")).run(request))).rejects.toMatchObject({
    code: "failed",
  });
});

test("Anthropic errors never repeat the key", async () => {
  const engine = anthropic(() =>
    Response.json({ type: "error", error: { type: "x", message: `bad ${KEY}` } }, { status: 401 }),
  );
  const failure = await all(engine.run(request)).catch((error) => error);
  expect(failure).toMatchObject({ code: "signed_out" });
  expect(failure.message).not.toContain(KEY);
  expect(await engine.status()).toEqual({ state: "signed_out" });
  expect(await anthropic(() => events("end_turn"), "").status()).toEqual({ state: "signed_out" });
});

test("asks again when the provider is overloaded, but not after other failures", async () => {
  for (const [status, tries, wanted] of [
    [503, 2, "Hi"],
    [500, 1, "failed"],
    [429, 1, "failed"],
  ] as const) {
    let asked = 0;
    const engine = openAi(
      () =>
        ++asked === 1
          ? new Response("", { status })
          : stream({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] }),
      { retryMs: [1, 1] },
    );
    const result = await all(engine.run(request)).then(
      ([first]) => (first?.type === "text" ? first.text : ""),
      () => "failed",
    );
    expect([result, asked]).toEqual([wanted, tries]);
  }
});

test("says so when a reply reached the length limit", async () => {
  const cut = openAi(() =>
    stream({ choices: [{ delta: { content: "Half" }, finish_reason: "length" }] }),
  );
  for (const engine of [cut, anthropic(() => events("max_tokens"))]) {
    const text = (await all(engine.run(request)))
      .map((event) => (event.type === "text" ? event.text : ""))
      .join("");
    expect(text).toMatch(/^(Half|Hello)\n\n\[The reply stops here/);
  }
});

test("a provider that says it is still working is not quiet", async () => {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(new TextEncoder().encode(text));
      for (let i = 0; i < 8; i++) {
        send(": PROCESSING\n\n");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      send('data: {"choices":[{"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\n');
      controller.close();
    },
  });
  const engine = openAi(() => new Response(body), { idleTimeoutMs: 250 });
  expect((await all(engine.run(request)))[0]).toEqual({ type: "text", text: "Hi" });
});

const files: Attachment[] = [
  { name: "a.png", type: "image/png", data: Buffer.from("png") },
  { name: "b.pdf", type: "application/pdf", data: Buffer.from("pdf") },
];
const refuses = (status: number) =>
  fake(() => Response.json({ error: { message: KEY } }, { status }));

test("sends files to an OpenAI-style provider before the text, and plain text without them", async () => {
  const bodies: Record<string, unknown>[] = [];
  const pdfOptions = { plugins: ["p"] };
  const engine = openAi(
    (_, init) => {
      bodies.push(JSON.parse(String(init.body)));
      return stream({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] });
    },
    { pdfOptions },
  );
  await all(engine.run({ ...request, files }));
  await all(engine.run({ ...request, files: files.slice(0, 1) }));
  await all(engine.run(request));
  const system = { role: "system", content: "Be kind." };
  const image = { type: "image_url", image_url: { url: "data:image/png;base64,cG5n" } };
  const file = { filename: "b.pdf", file_data: "data:application/pdf;base64,cGRm" };
  const text = { type: "text", text: "Hi" };
  expect(bodies[0]?.messages).toEqual([
    system,
    { role: "user", content: [image, { type: "file", file }, text] },
  ]);
  expect(bodies[0]).toMatchObject(pdfOptions);
  expect(bodies[1]?.messages).toEqual([system, { role: "user", content: [image, text] }]);
  expect(bodies[1]).not.toHaveProperty("plugins");
  expect(bodies[2]).toEqual({
    model: "m1",
    stream: true,
    stream_options: { include_usage: true },
    messages: [system, { role: "user", content: "Hi" }],
  });
});

test.each([400, 404, 415, 422])(
  "status %i with files says that they may be why",
  async (status) => {
    for (const engine of [
      openAi(() => new Response(KEY, { status })),
      new AnthropicApiEngine({ key: () => KEY, fetch: refuses(status) }),
    ]) {
      const failure = await all(engine.run({ ...request, files })).catch((error) => error);
      expect(failure).toMatchObject({ code: "failed", forOwner: true });
      expect(failure.message).toContain("may not take photos or files");
      const plain = await all(engine.run(request)).catch((error) => error);
      expect(plain.message).not.toContain("photos");
    }
  },
);

test("asks the provider's own rule what a model accepts", async () => {
  const data = [{ id: "models/a", sees: true }, { id: "b" }];
  const engine = openAi(() => Response.json({ data }), {
    accepts: (id, { sees }) => (id === "a" && sees ? ["image"] : undefined),
  });
  expect(await engine.models()).toEqual([
    { id: "a", label: "a", accepts: ["image"] },
    { id: "b", label: "b" },
  ]);
});

test("sends files to Anthropic before the text, and plain text without them", async () => {
  const sent: { messages: unknown }[] = [];
  const engine = new AnthropicApiEngine({
    key: () => KEY,
    fetch: fake((_, init) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response("", { status: 400 });
    }),
  });
  await all(engine.run({ ...request, files })).catch(() => {});
  await all(engine.run(request)).catch(() => {});
  expect(sent[0]?.messages).toEqual([
    {
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: "cG5n" } },
        {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: "cGRm" },
          title: "b.pdf",
        },
        { type: "text", text: "Hi" },
      ],
    },
  ]);
  expect(sent[1]?.messages).toEqual([{ role: "user", content: "Hi" }]);
});

test("reads from Anthropic's list what a model accepts", async () => {
  const no = { supported: false };
  const data = [
    { id: "new", display_name: "New", capabilities: null },
    { id: "blind", display_name: "Blind", capabilities: { image_input: no, pdf_input: no } },
  ];
  const engine = new AnthropicApiEngine({
    key: () => KEY,
    fetch: fake(() => Response.json({ data, has_more: false })),
  });
  expect((await engine.models()).map(({ accepts }) => accepts)).toEqual([["image", "pdf"], []]);
});

test("tells a local model how long to think, once Ollama says that it can", async () => {
  const sent: unknown[] = [];
  let ollama = true;
  const engine = openAi(
    (url, init) => {
      if (url.endsWith("/api/tags")) {
        const models = [{ name: "a:1b", capabilities: ["completion", "thinking"] }, { name: 5 }];
        return ollama ? Response.json({ models }) : new Response("no", { status: 404 });
      }
      if (url.endsWith("/models")) return Response.json({ data: [{ id: "a:1b" }] });
      sent.push(JSON.parse(String(init.body)).reasoning_effort);
      return stream({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] });
    },
    {
      mayBeOllama: true,
      efforts: ({ capabilities }) =>
        Array.isArray(capabilities) && capabilities.includes("thinking")
          ? ["none", "low", "high"]
          : undefined,
    },
  );
  expect(await engine.models()).toEqual([
    { id: "a:1b", label: "a:1b", efforts: ["none", "low", "high"] },
  ]);
  ollama = false;
  expect(await engine.models()).toEqual([{ id: "a:1b", label: "a:1b" }]);
  const model = "a:1b";
  // Not known to have levels now, and a server may refuse one that it does not know.
  await all(engine.run({ ...request, model, effort: "low" }));
  ollama = true;
  await engine.models();
  await all(engine.run({ ...request, model, effort: "low" }));
  await all(engine.run({ ...request, model, effort: "low", hurry: true }));
  await all(engine.run({ ...request, model, effort: "high", hurry: true }));
  await all(engine.run({ ...request, model }));
  expect(sent).toEqual([undefined, "low", "none", "none", undefined]);
});

test("lets only the owner's own server read the prompt ahead, one at a time", async () => {
  const bodies: Record<string, unknown>[] = [];
  let answer = () => {};
  const handler: Handler = async (_, init) => {
    bodies.push(JSON.parse(String(init.body)));
    if (bodies.length === 1) await new Promise<void>((resolve) => (answer = resolve));
    return stream({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] });
  };
  openAi(handler).prepare(request);
  expect(bodies).toEqual([]);
  const engine = openAi(handler, { readsAhead: true });
  const asked = { ...request, effort: "none" };
  engine.prepare(asked);
  engine.prepare(asked);
  await expect.poll(() => bodies.length).toBe(1);
  answer();
  await all(engine.run(asked));
  const [{ max_tokens, ...ahead } = {}, { stream: _, stream_options: __, ...real } = {}] = bodies;
  expect(max_tokens).toBe(1);
  expect(real).toEqual(ahead);
});

test("keeps what a local model has read as messages that never change", async () => {
  const bodies: Record<string, unknown>[] = [];
  const handler =
    (ollama: boolean): Handler =>
    async (url, init) => {
      if (String(url).endsWith("/api/tags")) {
        return ollama ? Response.json({ models: [] }) : new Response("", { status: 404 });
      }
      bodies.push(JSON.parse(String(init.body)));
      return stream({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] });
    };
  const chat = { ...request, settled: ["one", "two"], prompt: "one\ntwo\n\nNow: 10:01." };
  const own = openAi(handler(true), { readsAhead: true, mayBeOllama: true });
  own.prepare(chat);
  await expect.poll(() => bodies.length).toBe(1);
  await all(
    own.run({
      ...chat,
      settled: ["one", "two", "three"],
      prompt: "one\ntwo\nthree\n\nNow: 10:02.",
    }),
  );
  const said = (at: number) =>
    ((bodies[at]?.messages ?? []) as { role: string; content: string }[])
      .slice(1)
      .map(({ content }) => content);
  // The last one only ends the reading at the end of "two".
  expect(said(0)).toEqual(["one", "two", "."]);
  expect(said(1)).toEqual(["one", "two", "three", "Now: 10:02."]);
  await all(openAi(handler(false), { readsAhead: true, mayBeOllama: true }).run(chat));
  expect(said(2)).toEqual([chat.prompt]);
});

test("says that a local model has too little room", async () => {
  const refuse: Handler = () =>
    Response.json({ error: { message: "exceeds the available context size" } }, { status: 400 });
  const own = openAi(refuse, { needsKey: false });
  await expect(all(own.run(request))).rejects.toThrow("larger context length");
  await expect(all(openAi(refuse).run(request))).rejects.toThrow("too large for the model");
});

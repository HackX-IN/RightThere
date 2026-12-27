import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import { CodexCliEngine } from "../src/codex-cli.ts";
import type { Attachment, EngineEvent } from "../src/engine.ts";

const request = { model: "big", system: "Be kind.", prompt: "Hi" };

const engine = (mode: string, idleTimeoutMs = 10_000) =>
  new CodexCliEngine({
    cli: {
      command: process.execPath,
      prefixArgs: [join(import.meta.dirname, "fake-codex.mjs")],
    },
    env: { ...process.env, CODEX_HOME: mode },
    idleTimeoutMs,
  });

async function reply(events: AsyncIterable<EngineEvent>): Promise<string> {
  let text = "";
  for await (const event of events) if (event.type === "text") text += event.text;
  return text;
}

test("streams a reply and hides the account's email, also when it is split", async () => {
  const events: EngineEvent[] = [];
  for await (const event of engine("ok").run(request)) events.push(event);
  const text = events.map((event) => (event.type === "text" ? event.text : "")).join("");
  expect(text).toMatch(/^You are .+, hello$/);
  expect(text).not.toContain("owner@");
  expect(events.at(-1)).toEqual({ type: "done", inputTokens: 7, outputTokens: 3 });
});

test("starts with its own tools off, read-only, and without keeping the chat", async () => {
  const { args, started, turn } = JSON.parse(
    await reply(engine("echo").run({ ...request, effort: "low" })),
  );
  for (const feature of ["shell_tool", "unified_exec", "apps", "plugins", "hooks"]) {
    expect(args[args.indexOf(feature) - 1]).toBe("--disable");
  }
  expect(started).toMatchObject({
    model: "big",
    ephemeral: true,
    sandbox: "read-only",
    approvalPolicy: "never",
    baseInstructions: "Be kind.",
  });
  expect(started.cwd).toContain("rightthere-codex-");
  expect(turn.input[0].text).toBe("Hi");
  expect(turn.effort).toBe("low");
});

test("refuses anything Codex asks permission for", async () => {
  const answer = JSON.parse(await reply(engine("asks").run(request)));
  expect(answer.error.code).toBe(-32601);
  expect(answer.result).toBeUndefined();
});

test.each([
  ["signed-out", "signed_out"],
  ["limit", "usage_limit"],
  ["crash", "failed"],
])("reports %s as %s without the email", async (mode, code) => {
  const failure = await reply(engine(mode).run(request)).catch((error) => error);
  expect(failure).toMatchObject({ code });
  expect(failure.message).not.toContain("owner@");
});

test("stops when Codex goes quiet, and when the owner stops it", async () => {
  await expect(reply(engine("hang", 300).run(request))).rejects.toMatchObject({ code: "timeout" });
  const signal = AbortSignal.timeout(700);
  await expect(reply(engine("hang").run(request, signal))).rejects.toMatchObject({
    name: "TimeoutError",
  });
});

test("reports the plan but never the email", async () => {
  expect(await engine("ok").status()).toEqual({ state: "ready", version: "1.2.3", plan: "plus" });
  expect(await engine("signed-out").status()).toEqual({ state: "signed_out", version: "1.2.3" });
});

test("lists models with the default first and hidden ones left out", async () => {
  expect(await engine("ok").models()).toEqual([
    { id: "big", label: "Big", efforts: ["low"], accepts: ["image"] },
    { id: "small", label: "Small", accepts: [] },
  ]);
});

test("hands photos over as private files that are gone afterwards", async () => {
  const files: Attachment[] = [
    { name: "../../evil.png", type: "image/png", data: Buffer.from("one") },
    { name: "b.jpg", type: "image/jpeg", data: Buffer.from("two") },
  ];
  const sent = JSON.parse(await reply(engine("echo").run({ ...request, files })));
  const [first, second, last] = sent.turn.input;
  expect(sent.files).toEqual(["one", "two"]);
  expect(first).toEqual({ type: "localImage", path: join(sent.started.cwd, "image-1.png") });
  expect(dirname(second.path)).toBe(sent.started.cwd);
  expect(last).toEqual({ type: "text", text: "Hi", text_elements: [] });
  expect(existsSync(first.path)).toBe(false);

  const plain = JSON.parse(await reply(engine("echo").run(request)));
  expect(plain.turn.input).toEqual([last]);
});

test("says that Codex cannot read a PDF instead of leaving it out", async () => {
  const files: Attachment[] = [{ name: "a.pdf", type: "application/pdf", data: Buffer.from("x") }];
  await expect(reply(engine("echo").run({ ...request, files }))).rejects.toMatchObject({
    code: "failed",
    forOwner: true,
  });
});

test("turns off each tool server of the owner's own setup", async () => {
  const args = await reply(engine("mcp-servers").run(request));
  expect(args).toContain("-c mcp_servers.mail.enabled=false");
  expect(args).toContain("-c mcp_servers.files_2.enabled=false");
});

test("does not start when it cannot tell which tool servers Codex has", async () => {
  await expect(reply(engine("mcp-unknown").run(request))).rejects.toThrow("tool servers");
});

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cliEnv, findCli } from "../src/cli-process.ts";
import { type Attachment, ClaudeCliEngine, type EngineEvent } from "../src/index.ts";

const cli = {
  command: process.execPath,
  prefixArgs: [join(import.meta.dirname, "fake-claude.mjs")],
};

function run(prompt: string, options: { idleTimeoutMs?: number; signal?: AbortSignal } = {}) {
  const { signal, ...rest } = options;
  const engine = new ClaudeCliEngine({
    cli,
    env: { ...process.env, ANTHROPIC_API_KEY: "test-key", RIGHTTHERE_VAULT_KEY: "test-key" },
    ...rest,
  });
  return engine.run({ model: "sonnet", system: "Private memory", prompt }, signal);
}

async function collect(events: AsyncIterable<EngineEvent>) {
  let text = "";
  let done: EngineEvent | undefined;
  for await (const event of events) {
    if (event.type === "text") text += event.text;
    else done = event;
  }
  return { text, done };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("ClaudeCliEngine", () => {
  it("lists the models Claude Code reports, without the account or prices", async () => {
    const engine = new ClaudeCliEngine({ cli });
    const accepts = ["image", "pdf"];
    expect(await engine.models()).toEqual([
      {
        id: "sonnet",
        label: "Sonnet 5.5",
        hint: "Efficient for routine tasks",
        accepts,
        efforts: ["low", "high"],
      },
      { id: "opus", label: "Opus 5.5", hint: "Best for complex tasks", accepts },
      { id: "claude-opus-5", label: "Opus 5", accepts, older: true },
      { id: "plain", label: "Plain", accepts },
    ]);
  });

  it("falls back to the model families when Claude Code does not list its models", async () => {
    const env = { ...process.env, CLAUDE_CONFIG_DIR: "broken" };
    const models = await new ClaudeCliEngine({ cli, env }).models();
    expect(models.map(({ id }) => id)).toEqual(["sonnet", "haiku", "opus"]);
    for (const { accepts } of models) expect(accepts).toEqual(["image", "pdf"]);
  });

  it("sends files before the prompt as one message, and changes nothing without files", async () => {
    const inspect = async (files?: Attachment[]) => {
      const request = { model: "haiku", system: "s", prompt: "inspect", ...(files && { files }) };
      return JSON.parse((await collect(new ClaudeCliEngine({ cli }).run(request))).text);
    };
    const sent = await inspect([
      { name: "a.png", type: "image/png", data: Buffer.from("png") },
      { name: "b.pdf", type: "application/pdf", data: Buffer.from("pdf") },
    ]);
    expect(sent.args.slice(0, 3)).toEqual(["-p", "--input-format", "stream-json"]);
    expect(sent.env).toContain("CLAUDE_CODE_DISABLE_ATTACHMENTS");
    expect(sent.message).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: "cG5n" } },
          {
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: "cGRm" },
            title: "b.pdf",
          },
          { type: "text", text: "inspect" },
        ],
      },
    });
    for (const files of [undefined, []]) {
      const plain = await inspect(files);
      expect(plain.message).toBeUndefined();
      expect(plain.args).not.toContain("--input-format");
    }
  });

  it("passes on the effort, and nothing that is not one", async () => {
    const args = async (effort: string) => {
      const request = { model: "sonnet", system: "s", prompt: "inspect", effort };
      return JSON.parse((await collect(new ClaudeCliEngine({ cli }).run(request))).text).args;
    };
    const given = await args("high");
    expect(given[given.indexOf("--effort") + 1]).toBe("high");
    expect(await args("--evil")).not.toContain("--effort");
  });

  it("streams text and counts cached input", async () => {
    expect(await collect(run("hi"))).toEqual({
      text: "Hello",
      done: { type: "done", inputTokens: 10, outputTokens: 2 },
    });
  });

  it("keeps secrets out of the CLI and its built-in tools off", async () => {
    const seen = JSON.parse((await collect(run("inspect"))).text);
    expect(seen.system).toMatch(/^Private memory\n/);
    expect(seen.args).not.toContain("Private memory");
    expect(seen.env).not.toContain("ANTHROPIC_API_KEY");
    expect(seen.env).not.toContain("RIGHTTHERE_VAULT_KEY");
    expect(seen.args[seen.args.indexOf("--tools") + 1]).toBe("");
    expect(seen.args[seen.args.indexOf("--setting-sources") + 1]).toBe("");
    expect(seen.env).toContain("CLAUDE_CODE_DISABLE_ATTACHMENTS");
    expect(seen.args).toContain("--strict-mcp-config");
    expect(seen.args).toContain("--no-session-persistence");
    expect(existsSync(seen.cwd)).toBe(false);
  });

  it("removes the account's email, even split over pieces or spelled out", async () => {
    expect((await collect(run("email"))).text).toBe(
      "It is [private email], or [private email]. Bye owner",
    );
    const error = await collect(run("email-error")).catch((reason: Error) => reason);
    expect(String(error)).not.toContain("owner@example.com");
  });

  it("keeps the email when only the owner will see the reply", async () => {
    const engine = new ClaudeCliEngine({ cli });
    const request = { model: "haiku", system: "", prompt: "email", revealAccountEmail: true };
    expect((await collect(engine.run(request))).text).toContain("Owner@example.com");
  });

  it("does not reply when it cannot tell which email to remove", async () => {
    const engine = new ClaudeCliEngine({
      cli,
      env: { ...process.env, CLAUDE_CONFIG_DIR: "broken" },
    });
    const events = engine.run({ model: "haiku", system: "", prompt: "hi" });
    await expect(collect(events)).rejects.toMatchObject({ code: "failed" });
  });

  it.each([
    ["limit", "usage_limit"],
    ["refused", "plan_refused"],
    ["signed-out", "signed_out"],
    ["crash", "failed"],
  ])("reports %s as %s", async (prompt, code) => {
    await expect(collect(run(prompt))).rejects.toMatchObject({ code });
  });

  it("stops the process when aborted", async () => {
    const controller = new AbortController();
    let pid = 0;
    const running = (async () => {
      for await (const event of run("hang", { signal: controller.signal })) {
        if (event.type === "text") pid = Number(event.text);
        controller.abort(new Error("stopped by owner"));
      }
    })();
    await expect(running).rejects.toThrow("stopped by owner");
    await expect.poll(() => isAlive(pid)).toBe(false);
  });

  it("stops the process when the reader leaves early", async () => {
    let pid = 0;
    for await (const event of run("hang")) {
      if (event.type === "text") pid = Number(event.text);
      break;
    }
    await expect.poll(() => isAlive(pid)).toBe(false);
  });

  it("uses the CLI that was started ahead, and only for the same instructions", async () => {
    const engine = new ClaudeCliEngine({ cli, env: { ...process.env } });
    const plain = { model: "sonnet", system: "Private memory", effort: "low" };
    engine.prepare(plain);
    engine.prepare(plain);
    const first = await collect(engine.run({ ...plain, prompt: "hello" }));
    const second = await collect(engine.run({ ...plain, system: "Other", prompt: "hello" }));
    expect(first.text).toBe(second.text);
    expect(first.text).not.toBe("");
  });

  it("starts ahead in the mode that waits for its question", async () => {
    const engine = new ClaudeCliEngine({ cli });
    const plain = { model: "sonnet", system: "Private memory" };
    engine.prepare(plain);
    const { text } = await collect(engine.run({ ...plain, prompt: "inspect" }));
    const { args, message } = JSON.parse(text);
    expect(args.slice(0, 3)).toEqual(["-p", "--input-format", "stream-json"]);
    expect(message.message.content).toEqual([{ type: "text", text: "inspect" }]);
  });

  it("times out a silent CLI", async () => {
    await expect(collect(run("hang", { idleTimeoutMs: 1500 }))).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("reports the plan but not the account's email", async () => {
    const status = await new ClaudeCliEngine({ cli }).status();
    expect(status).toEqual({ state: "ready", version: "2.1.330", plan: "pro" });
  });

  it("reports a missing CLI", async () => {
    const engine = new ClaudeCliEngine({ cli: { command: join(import.meta.dirname, "missing") } });
    expect(await engine.status()).toEqual({ state: "not_installed" });
    await expect(
      collect(engine.run({ model: "sonnet", system: "", prompt: "hi" })),
    ).rejects.toMatchObject({ code: "not_installed" });
  });
});

describe("CLI helpers", () => {
  it("passes only allowlisted variables, whatever their case", () => {
    const env = cliEnv({ Path: "x", OPENAI_API_KEY: "test-key", CUSTOM: "y", OTHER: "z" }, [
      "CUSTOM",
    ]);
    expect(env).toEqual({ Path: "x", CUSTOM: "y" });
  });

  it("ignores relative PATH entries, which could run a planted program", () => {
    expect(findCli("rightthere-no-such-cli", { PATH: "." })).toBeUndefined();
  });
});

it("searches the web on the plan and keeps pages and summary apart", async () => {
  const engine = new ClaudeCliEngine({ cli });
  const found = await engine.search("night trains");
  expect(found.pages[0]).toEqual({ title: "About night trains", url: "https://example.com/a" });
  expect(found.summary).toBe("They agree.");
  await expect(engine.search("nothing")).rejects.toThrow();
  await engine.close();
});

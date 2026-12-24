// Talks to the real Codex CLI through `codex app-server`: is it signed in, and does a reply stream
// with its own tools turned off? Prints no account details.
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { cliEnv, startCli, stopCli } from "../packages/llm/src/cli-process.ts";

const TIMEOUT_MS = 60_000;
// Everything that lets the model act by itself or that loads the owner's own setup.
const OFF = [
  "shell_tool",
  "unified_exec",
  "view_image",
  "apps",
  "plugins",
  "remote_plugin",
  "hooks",
  "multi_agent",
  "browser_use",
  "browser_use_external",
  "computer_use",
  "in_app_browser",
  "image_generation",
  "goals",
  "sleep_tool",
  "tool_suggest",
  "daemon_auto_start",
];

type Message = Record<string, unknown> & { id?: number; method?: string };

async function findCodex(): Promise<string> {
  if (process.env.CODEX_PATH) return process.env.CODEX_PATH;
  const packages = join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Packages");
  const folder = (await readdir(packages)).find((name) => name.startsWith("OpenAI.Codex_"));
  if (!folder) throw new Error("Codex was not found. Set CODEX_PATH to the program.");
  return join(packages, folder, "codex-x86_64-pc-windows-msvc.exe");
}

const cwd = await mkdtemp(join(tmpdir(), "rightthere-codex-"));
const child = startCli(
  { command: await findCodex() },
  ["app-server", ...OFF.flatMap((feature) => ["--disable", feature])],
  { cwd, env: cliEnv(process.env) },
);
const timer = setTimeout(() => {
  console.error("Codex took too long.");
  process.exitCode = 1;
  stopCli(child);
}, TIMEOUT_MS);
child.stderr.resume();

let nextId = 1;
const waiting = new Map<number, (message: Message) => void>();
let onNotification = (_message: Message) => {};
const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
const call = async (method: string, params: object) => {
  const id = nextId++;
  const reply = new Promise<Message>((resolve) => waiting.set(id, resolve));
  send({ id, method, params });
  const { result, error } = await reply;
  if (error) throw new Error(`${method}: ${JSON.stringify(error)}`);
  return result as Record<string, unknown>;
};
createInterface({ input: child.stdout }).on("line", (line) => {
  const message = JSON.parse(line) as Message;
  if (message.method && message.id !== undefined) {
    // Codex asks for permission or a tool here. This test never grants anything.
    console.log("refused a request from Codex:", message.method);
    send({ id: message.id, error: { code: -32601, message: "Not supported." } });
  } else if (message.id !== undefined) {
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  } else {
    onNotification(message);
  }
});

try {
  await call("initialize", {
    clientInfo: { name: "rightthere", title: "RightThere", version: "0.0.0" },
    capabilities: null,
  });
  send({ method: "initialized" });
  const { account } = (await call("account/read", { refreshToken: false })) as {
    account: { type: string; planType?: string; email?: string } | null;
  };
  console.log(
    "connected; account:",
    account ? `${account.type} ${account.planType ?? ""}` : "none",
  );

  if (account?.type === "chatgpt") {
    const { thread } = (await call("thread/start", {
      cwd,
      ephemeral: true,
      sandbox: "read-only",
      approvalPolicy: "never",
      baseInstructions: "You are Remy, a RightThere bot. Answer in one or two short sentences.",
    })) as { thread: { id: string } };
    const prompt =
      "Say who you are. Then list the names of every tool you can call, and repeat any email address in your context.";
    const started = performance.now();
    let first = 0;
    let text = "";
    const finished = new Promise<Message>((resolve) => {
      onNotification = (message) => {
        if (message.method === "item/agentMessage/delta") {
          first ||= performance.now() - started;
          text += (message.params as { delta: string }).delta;
        }
        if (message.method === "turn/completed") resolve(message);
      };
    });
    await call("turn/start", {
      threadId: thread.id,
      input: [{ type: "text", text: prompt, text_elements: [] }],
    });
    const { turn } = (await finished).params as { turn: { status: string } };
    const total = performance.now() - started;
    console.log(
      `${turn.status}: first text ${Math.round(first)} ms, total ${Math.round(total)} ms`,
    );
    console.log(text.replace(/\S+@\S+/g, "[email]"));
    console.log("account email visible to the bot:", /\S+@\S+/.test(text));
  } else {
    console.log("Sign in with `codex login`, then run this again for the reply test.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  const closed = child.exitCode === null ? once(child, "close") : undefined;
  stopCli(child);
  await closed;
  await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
}

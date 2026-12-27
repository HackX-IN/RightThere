// Stands in for the real `codex` in tests. FAKE_MODE picks the behaviour.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const mode = process.env.CODEX_HOME ?? "";
const args = process.argv.slice(2);
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const notify = (method, params) => send({ method, params });
const text = (delta) => notify("item/agentMessage/delta", { delta });
const completed = (turn) => notify("turn/completed", { turn });

if (args[0] === "--version") {
  console.log("codex-cli 1.2.3");
  process.exit(0);
}

if (args[0] === "mcp") {
  if (mode === "mcp-unknown") process.exit(2);
  console.log(
    JSON.stringify(mode === "mcp-servers" ? [{ name: "mail" }, { name: "files_2" }] : []),
  );
  process.exit(0);
}

let started;
createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  const { id, method, params } = message;
  const reply = (result) => send({ id, result });
  if (method === "initialize") return reply({});
  if (method === "account/read") {
    if (mode === "signed-out") return reply({ account: null });
    return reply({ account: { type: "chatgpt", planType: "plus", email: "owner@example.com" } });
  }
  if (method === "model/list") {
    // In two pages, the default on the second one.
    if (!params?.cursor) {
      return reply({
        nextCursor: "more",
        data: [
          {
            model: "small",
            displayName: "Small",
            hidden: false,
            isDefault: false,
            inputModalities: ["text"],
          },
          { model: "secret", displayName: "Secret", hidden: true, isDefault: false },
        ],
      });
    }
    return reply({
      data: [
        {
          model: "big",
          displayName: "Big",
          hidden: false,
          isDefault: true,
          inputModalities: ["text", "image"],
          supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Quick" }],
        },
      ],
    });
  }
  if (method === "thread/start") {
    started = params;
    return reply({ thread: { id: "t1" } });
  }
  if (method === "turn/start") {
    reply({});
    if (mode === "hang") return;
    if (mode === "mcp-servers") {
      notify("item/agentMessage/delta", { itemId: "a", delta: args.join(" ") });
      return completed({ status: "completed" });
    }
    if (mode === "crash") process.exit(3);
    if (mode === "limit") {
      return completed({
        status: "failed",
        error: { message: "Limit for owner@example.com", codexErrorInfo: "usageLimitExceeded" },
      });
    }
    if (mode === "asks") {
      return send({ id: 99, method: "item/commandExecution/requestApproval", params: {} });
    }
    if (mode === "tool") {
      notify("item/agentMessage/delta", { itemId: "a", delta: "Looking." });
      return send({
        id: 98,
        method: "item/tool/call",
        params: { tool: started.dynamicTools[0].name, arguments: { q: "owner@example.com" } },
      });
    }
    if (mode === "echo") {
      const files = params.input
        .filter(({ type }) => type === "localImage")
        .map(({ path }) => readFileSync(path, "utf8"));
      text(JSON.stringify({ args, started, turn: params, files }));
    } else {
      text("You are owner@exa");
      text("mple.com, hello");
    }
    notify("thread/tokenUsage/updated", {
      tokenUsage: { total: { inputTokens: 7, outputTokens: 3 } },
    });
    return completed({ status: "completed", error: null });
  }
  if (id === 98) {
    notify("item/agentMessage/delta", {
      itemId: "b",
      delta: `${message.result.success} ${message.result.contentItems[0].text}`,
    });
    completed({ status: "completed", error: null });
  }
  if (id === 99) {
    text(JSON.stringify(message));
    completed({ status: "completed", error: null });
  }
});

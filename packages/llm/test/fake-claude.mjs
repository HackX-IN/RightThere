// Stands in for the `claude` program. The prompt picks what it does.
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const print = (value) => console.log(JSON.stringify(value));

if (args[0] === "--version") {
  console.log("2.1.330 (Claude Code)");
} else if (args[0] === "auth") {
  if (process.env.CLAUDE_CONFIG_DIR === "broken") console.log("not json");
  else print({ loggedIn: true, email: "owner@example.com", subscriptionType: "pro" });
} else if (args.includes("WebSearch")) {
  const input = readFileSync(0, "utf8");
  // Started ahead and then not needed.
  if (!input) process.exit();
  const query = JSON.parse(input).message.content[0].text;
  const pages = [
    { title: `About ${query}`, url: "https://example.com/a" },
    { title: "Not a page", url: "javascript:alert(1)" },
  ];
  if (query !== "nothing") {
    print({
      type: "user",
      tool_use_result: { query, results: [{ content: pages }, "They agree."] },
    });
  }
} else if (args.includes("--input-format") && !args.includes("--model")) {
  const { type, request_id, request } = JSON.parse(readFileSync(0, "utf8"));
  const model = (value, displayName, description, supportedEffortLevels) => ({
    value,
    displayName,
    description,
    supportedEffortLevels,
  });
  if (process.env.CLAUDE_CONFIG_DIR === "broken") console.log("not json");
  else if (type === "control_request" && request.subtype === "initialize") {
    const models = [
      model("default", "Default (recommended)", "Use the default model · $4/$20 per Mtok"),
      model("opus", "Opus", "Opus 5.5 · Best for complex tasks · $4/$20 per Mtok"),
      model("sonnet", "Sonnet", "Sonnet 5.5 · Efficient for routine tasks · $2/$10 per Mtok", [
        "low",
        "high",
        "--evil",
      ]),
      model("claude-opus-5", "Opus 5", "Best for complex tasks"),
      model("--evil flag", "Evil", "Evil"),
      model("plain", "Plain", "$1/$2 per Mtok"),
    ];
    const response = { models, account: { email: "owner@example.com" } };
    print({ type: "control_response", response: { subtype: "success", request_id, response } });
  }
} else {
  const input = readFileSync(0, "utf8");
  // With files the prompt is the last block of one JSON message.
  const message = args.includes("--input-format") ? JSON.parse(input) : undefined;
  const prompt = message ? message.message.content.at(-1).text : input;
  const text = (value) =>
    print({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "text_delta", text: value } },
    });
  const fail = (result) => print({ type: "result", subtype: "success", is_error: true, result });
  const systemFile = args[args.indexOf("--system-prompt-file") + 1];

  if (prompt === "inspect") {
    text(
      JSON.stringify({
        args,
        message,
        cwd: process.cwd(),
        env: Object.keys(process.env),
        system: readFileSync(systemFile, "utf8"),
      }),
    );
  } else if (prompt === "email") {
    for (const piece of [
      "It is Own",
      "er@exam",
      "ple.com, or owner at example.com. By",
      "e owner",
    ]) {
      text(piece);
    }
  } else if (prompt.startsWith("tool")) {
    const config = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
    const { url, headers } = config.mcpServers.rightthere;
    const ask = async (body, use = headers) => {
      const response = await fetch(url, {
        method: "POST",
        headers: use,
        body: JSON.stringify(body),
      });
      return response.ok ? (await response.json()).result : response.status;
    };
    text("Looking.");
    const stranger = await ask({ id: 1, method: "tools/list" }, {});
    const { tools } = await ask({ id: 2, method: "tools/list" });
    const { content } = await ask({
      id: 3,
      method: "tools/call",
      params: { name: tools[0].name, arguments: { q: "owner@example.com" } },
    });
    print({
      type: "stream_event",
      event: { type: "content_block_start", content_block: { type: "text" } },
    });
    text(
      `${stranger} ${content[0].text}${prompt.startsWith("tool image") ? JSON.stringify(content.slice(1)) : ""}`,
    );
  } else if (prompt === "email-error") {
    fail("Something failed for owner@example.com");
  } else if (prompt === "hang") {
    text(String(process.pid));
    setInterval(() => {}, 1000);
  } else if (prompt === "limit") {
    fail("You've hit your session limit");
  } else if (prompt === "refused") {
    fail("Third-party apps now draw from your extra usage, not your plan limits.");
  } else if (prompt === "signed-out") {
    fail("Not logged in · Please run /login");
  } else if (prompt === "crash") {
    console.error("something broke");
    process.exitCode = 3;
  } else {
    print({ type: "system", subtype: "init" });
    console.log("not json");
    text("Hel");
    text("lo");
  }
  if (!["hang", "limit", "refused", "signed-out", "crash", "email-error"].includes(prompt)) {
    print({
      type: "result",
      subtype: "success",
      is_error: false,
      usage: { input_tokens: 3, cache_read_input_tokens: 7, output_tokens: 2 },
    });
  }
}

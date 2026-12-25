import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ClaudeConnectors, ConnectorUnavailableError } from "../src/index.ts";

const cli = {
  command: process.execPath,
  prefixArgs: [join(import.meta.dirname, "fake-connectors.mjs")],
};
let connectors = new ClaudeConnectors({ cli });
afterEach(async () => {
  await connectors.close();
  connectors = new ClaudeConnectors({ cli });
});

it("waits for an app that is starting, and lists only apps of the Claude account", async () => {
  const found = await connectors.list("Gmail");
  expect(found.map(({ name, state }) => `${name}: ${state}`)).toEqual([
    "Gmail: connected",
    "Google Drive: needs_sign_in",
  ]);
});

it("calls a tool of a connected app and passes on a refusal", async () => {
  const sent = await connectors.call("Gmail", "send_message", { to: "kim@example.com" });
  expect(sent.isError).toBe(false);
  expect(JSON.parse(sent.text)).toEqual({
    tool: "mcp__claude_ai_Gmail__send_message",
    args: { to: "kim@example.com" },
  });
  expect(await connectors.call("Gmail", "send_message", { to: "nobody" })).toEqual({
    text: "No such address",
    isError: true,
  });
});

it("sends nothing when the app is not connected or does not offer the tool", async () => {
  for (const [app, tool] of [
    ["Google Drive", "send_message"],
    ["Gmail", "delete_everything"],
    ["Notion", "send_message"],
  ] as const) {
    const signal = AbortSignal.timeout(1500);
    const failure = await connectors.call(app, tool, {}, signal).catch((error) => error);
    if (app !== "Notion") expect(failure).toBeInstanceOf(ConnectorUnavailableError);
    else expect(failure.name).toBe("TimeoutError");
  }
});

it("does not call it done when the program stops in the middle, and starts it again", async () => {
  const failure = await connectors.call("Gmail", "stop", {}).catch((error) => error);
  expect(failure).toBeInstanceOf(Error);
  expect(failure).not.toBeInstanceOf(ConnectorUnavailableError);
  expect((await connectors.call("Gmail", "list_labels", {})).isError).toBe(false);
});

it("lets a running call finish before it starts anew", async () => {
  await connectors.list("Gmail");
  const sending = connectors.call("Gmail", "send_message", { to: "slow" });
  await connectors.restart();
  expect((await sending).isError).toBe(false);
});

it("says so when Claude Code is missing", async () => {
  const none = new ClaudeConnectors({ env: { PATH: "" } });
  await expect(none.list()).rejects.toBeInstanceOf(ConnectorUnavailableError);
});

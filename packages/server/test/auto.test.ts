import { describe, expect, it } from "vitest";
import { COMPOSIO, withAccounts } from "../src/app-catalog.ts";
import { autoKind, REVIEW_SYSTEM, saysYes } from "../src/auto.ts";
import type { ToolInfo, ToolSource } from "../src/tool-source.ts";
import { type Script, start } from "./helpers.ts";

const mcp = { kind: "mcp", name: "mail" };
const kind = (name: string, input: Record<string, unknown> = {}, source = mcp, changes = true) =>
  autoKind(source, { name, changes }, input, !changes);

describe("what Auto may consider", () => {
  it("never leaves lasting or public actions to the second model", () => {
    for (const name of [
      "send_email",
      "send_draft",
      "delete_event",
      "create_comment",
      "create_issue",
      "create_pull_request",
      "create_post",
      "update_permission",
      "addMember",
      "mail_reply",
      "make_thing",
    ]) {
      expect(kind(name), name).toBe("ask");
    }
  });

  it("checks small changes, unless they bring other people in", () => {
    expect(kind("create_event", { title: "Gym" })).toBe("check");
    expect(kind("create_draft", { to: "ana@example.com" })).toBe("check");
    expect(kind("create_event", { title: "Gym", attendees: ["ana"] })).toBe("ask");
    expect(kind("update_page", { page: { visibility: "public" } })).toBe("ask");
    expect(kind("create_note", { text: "x".repeat(5000) })).toBe("ask");
  });

  it("asks about programs, clicks and schedules, and looks on its own", () => {
    const own = (name: string) => ({ kind: "builtin", name });
    expect(kind("fill", {}, own("browser"))).toBe("check");
    expect(kind("click", {}, own("browser"))).toBe("ask");
    expect(kind("open", {}, own("browser"))).toBe("check");
    expect(kind("add", {}, own("schedules"))).toBe("ask");
    expect(kind("windows", {}, own("apps"), false)).toBe("ask");
    expect(kind("search_messages", {}, mcp, false)).toBe("look");
  });

  it("judges what Composio runs by each action in it, not by the tool that runs them", () => {
    const composio = { kind: "mcp", name: "Composio", target: COMPOSIO.address };
    const run = (...tools: [string, Record<string, unknown>?][]) =>
      autoKind(
        composio,
        { name: "COMPOSIO_MULTI_EXECUTE_TOOL", changes: true },
        { tools: tools.map(([tool_slug, given]) => ({ tool_slug, arguments: given ?? {} })) },
        false,
      );
    expect(run(["GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS"], ["GMAIL_FETCH_EMAILS"])).toBe("look");
    expect(run(["GITHUB_LIST_REPOSITORY_ISSUES"])).toBe("look");
    expect(run(["GOOGLECALENDAR_CREATE_EVENT", { summary: "Gym" }])).toBe("check");
    expect(run(["GMAIL_SEND_EMAIL", { to: "ana@example.com" }])).toBe("ask");
    expect(run(["GMAIL_FETCH_EMAILS"], ["GMAIL_DELETE_MESSAGE"])).toBe("ask");
    expect(run(["GOOGLEDRIVE_GET_OR_CREATE_FOLDER"])).toBe("ask");
    expect(run(["GOOGLECALENDAR_CREATE_EVENT", { attendees: ["ana"] }])).toBe("ask");
    expect(run(["not a slug"])).toBe("ask");
    expect(run()).toBe("ask");
    const bash = { name: "COMPOSIO_REMOTE_BASH_TOOL", changes: true };
    expect(autoKind(composio, bash, { command: "ls" }, false)).toBe("ask");
  });

  it("puts the account beside the action, the usual one when none is named", () => {
    const given = {
      tools: [
        { tool_slug: "GMAIL_SEND_EMAIL", arguments: { account: "gmail_a", subject: "Hi" } },
        { tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} },
        { tool_slug: "GITHUB_LIST_ISSUES", arguments: {} },
      ],
    };
    // Large results come back to the model, not to Composio's side.
    expect(withAccounts("COMPOSIO_MULTI_EXECUTE_TOOL", given, {})).toMatchObject({
      sync_response_to_workbench: false,
    });
    expect(withAccounts("COMPOSIO_MULTI_EXECUTE_TOOL", given, { gmail: "gmail_b" }).tools).toEqual([
      { tool_slug: "GMAIL_SEND_EMAIL", arguments: { subject: "Hi" }, account: "gmail_a" },
      { tool_slug: "GMAIL_FETCH_EMAILS", arguments: {}, account: "gmail_b" },
      { tool_slug: "GITHUB_LIST_ISSUES", arguments: {} },
    ]);
  });

  it("takes only a plain yes", () => {
    expect(saysYes("YES")).toBe(true);
    expect(saysYes("yes.\n")).toBe(true);
    for (const answer of ["NO", "Yes, but check it", "", "I would say yes"]) {
      expect(saysYes(answer), answer).toBe(false);
    }
  });
});

const input = { type: "object", properties: { title: { type: "string" } }, required: ["title"] };
const tool = (name: string): ToolInfo => ({
  name,
  description: "Does it.",
  inputSchema: input,
  changes: true,
});

/** A bot on Auto whose first reply calls `name` twice with the same input. */
async function setup(name: string, verdict: string | Error) {
  const called: string[] = [];
  const source: ToolSource = {
    list: async () => [tool("create_note"), tool("send_note")],
    call: async (asked) => {
      called.push(asked);
      return { text: "Saved." };
    },
    close: async () => {},
  };
  const reviews: string[] = [];
  const answers: string[] = [];
  let replies = 0;
  const script: Script = async function* (request) {
    if (request.system === REVIEW_SYSTEM) {
      reviews.push(request.prompt);
      expect(request.tools).toBeUndefined();
      if (verdict instanceof Error) throw verdict;
      yield verdict;
      return;
    }
    if (replies++ === 0) {
      for (let turn = 0; turn < 2; turn++) {
        const answer = await request.tools?.call(`mail_${name}`, { title: "Milk" });
        answers.push(answer?.text ?? "");
      }
    }
    yield "Done.";
  };
  const server = start(script, ":memory:", undefined, async () => source);
  const { api } = server;
  const botId = await server.addBot("Kit");
  await api.bots.setPermission({ id: botId, permission: "smart" });
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const thread = await api.threads.create({ title: "Kit", botIds: [botId] });
  await api.messages.send({ threadId: thread.id, text: "Note that I need milk" });
  await server.settled(thread.id);
  const { messages } = await api.messages.list({ threadId: thread.id });
  return { api, called, reviews, answers, messages };
}

describe("a bot on Auto", () => {
  it("makes a small change the owner asked for, once, and shows it", async () => {
    const { api, called, reviews, messages } = await setup("create_note", "YES");
    expect(called).toEqual(["create_note"]);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toContain("Note that I need milk");
    expect(messages.flatMap(({ steps }) => steps)).toMatchObject([{ auto: true, status: "done" }]);
    expect((await api.audit.list({})).map(({ decision }) => decision)).toContain("auto");
  });

  it.each([["NO"], [new Error("offline")]])("waits for the owner on %s", async (verdict) => {
    const { called, messages } = await setup("create_note", verdict);
    expect(called).toEqual([]);
    expect(messages.flatMap(({ actions }) => actions)).toMatchObject([{ status: "waiting" }]);
  });

  it("asks before sending without consulting the second model", async () => {
    const { called, reviews, messages } = await setup("send_note", "YES");
    expect(called).toEqual([]);
    expect(reviews).toEqual([]);
    expect(messages.flatMap(({ actions }) => actions)).toHaveLength(1);
  });
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPOSIO } from "../src/app-catalog.ts";
import { appTargets, pathTargets, readMarks, readPath } from "../src/targets.ts";
import type { ToolInfo } from "../src/tool-source.ts";
import { start } from "./helpers.ts";

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "targets-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const WRITE: ToolInfo = {
  name: "write",
  description: "Writes a file.",
  inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  changes: true,
};

/** A bot whose first reply calls each of `inputs` once, on a local program. */
async function asked(inputs: object[], call = async () => ({ text: "Written." })) {
  const source = { list: async () => [WRITE], call: vi.fn(call), close: async () => {} };
  let turns = 0;
  const server = start(
    async function* (request) {
      if (turns++ === 0) for (const input of inputs) await request.tools?.call("disk_write", input);
      yield "Reply.";
    },
    ":memory:",
    undefined,
    async () => source,
    folder,
  );
  const { api } = server;
  const botId = await server.addBot("Kit");
  const programs = { mcpServers: { "disk-tool": { command: "node", args: [] } } };
  writeFileSync(join(folder, "programs.json"), JSON.stringify(programs));
  const { id } = await api.tools.add({ name: "disk", kind: "program", target: "disk-tool" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
  await api.messages.send({ threadId, text: "Write it" });
  await server.settled(threadId);
  const actions = async () =>
    (await api.messages.list({ threadId })).messages.flatMap((one) => one.actions);
  return { ...server, source, threadId, actions };
}

describe("an approval that waited", () => {
  it("does nothing when the file changed after the bot asked", async () => {
    const path = join(folder, "plan.txt");
    writeFileSync(path, "old");
    const { api, source, actions, settled, threadId } = await asked([{ path, content: "new" }]);
    await vi.waitFor(async () => expect((await actions())[0]?.checked).toBe(true));
    writeFileSync(path, "changed by the owner");
    await api.approvals.approve({ id: (await actions())[0]?.id ?? "" });
    await settled(threadId);
    expect(source.call).not.toHaveBeenCalled();
    expect((await actions())[0]?.status).toBe("failed");
  });

  it("runs when nothing changed, and its own change does not stop the next one", async () => {
    const path = join(folder, "plan.txt");
    writeFileSync(path, "old");
    let turn = 0;
    const { api, source, actions, settled, threadId } = await asked(
      [
        { path, content: "one" },
        { path, content: "two" },
      ],
      async () => {
        writeFileSync(path, `written ${"x".repeat(++turn)}`);
        return { text: "Written." };
      },
    );
    await vi.waitFor(async () => expect((await actions()).every((a) => a.checked)).toBe(true));
    for (const { id } of await actions()) await api.approvals.approve({ id });
    await settled(threadId);
    expect(source.call).toHaveBeenCalledTimes(2);
  });

  it("says when nothing is known about what it is about", async () => {
    const { actions } = await asked([{ path: "notes.txt" }]);
    expect((await actions())[0]).toMatchObject({ checked: false, askedAt: expect.any(Number) });
  });
});

describe("an approval for a connected app", () => {
  /** A bot that wants to answer a conversation, in an app whose looks are answered by `look`. */
  async function reply(look: () => string) {
    const run: ToolInfo = {
      name: "COMPOSIO_MULTI_EXECUTE_TOOL",
      description: "Runs actions.",
      inputSchema: { type: "object", properties: { tools: { type: "array" } } },
      changes: true,
    };
    const slugs: string[] = [];
    const source = {
      list: async () => [run],
      call: async (_: string, input: Record<string, unknown>) => {
        const [one] = input.tools as { tool_slug: string }[];
        slugs.push(one?.tool_slug ?? "");
        return { text: one?.tool_slug === "GMAIL_REPLY_TO_THREAD" ? "Sent." : look() };
      },
      close: async () => {},
    };
    let turns = 0;
    const server = start(
      async function* (request) {
        if (turns++ === 0) {
          await request.tools?.call("composio_COMPOSIO_MULTI_EXECUTE_TOOL", {
            tools: [{ tool_slug: "GMAIL_REPLY_TO_THREAD", arguments: { thread_id: "t1" } }],
          });
        }
        yield "Reply.";
      },
      ":memory:",
      undefined,
      async () => source,
    );
    const { api } = server;
    const botId = await server.addBot("Kit");
    const { id } = await api.tools.add({ name: "composio", kind: "mcp", target: COMPOSIO.address });
    await api.tools.refresh({ id });
    await api.tools.setBot({ id, botId, on: true });
    const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
    await api.messages.send({ threadId, text: "Answer Ana" });
    await server.settled(threadId);
    const action = async () =>
      (await api.messages.list({ threadId })).messages.flatMap((one) => one.actions)[0];
    await vi.waitFor(async () => expect((await action())?.checked).toBe(true));
    return { ...server, threadId, slugs, action };
  }
  const messages = (...ids: string[]) =>
    JSON.stringify({ data: { messages: ids.map((messageId) => ({ messageId })) } });

  it.each([
    ["a new message came", () => messages("a", "b"), "failed", false],
    ["the app does not answer as expected", () => "Try later.", "failed", false],
    ["nothing is new", () => messages("a"), "done", true],
  ])("when %s", async (_, later, status, isSent) => {
    let look = () => messages("a");
    const { api, slugs, action, settled, threadId } = await reply(() => look());
    look = later;
    await api.approvals.approve({ id: (await action())?.id ?? "" });
    await settled(threadId);
    expect((await action())?.status).toBe(status);
    expect(slugs.includes("GMAIL_REPLY_TO_THREAD")).toBe(isSent);
  });
});

describe("what an action is about", () => {
  it("finds the conversation, the event and the file, with the account they are in", () => {
    const found = appTargets([
      {
        tool_slug: "GMAIL_REPLY_TO_THREAD",
        arguments: { thread_id: "t1", message_body: "Hi" },
        account: "gmail_a",
      },
      {
        tool_slug: "GOOGLECALENDAR_DELETE_EVENT",
        arguments: { event_id: "e1", calendar_id: "work" },
      },
      { tool_slug: "GOOGLEDRIVE_TRASH_FILE", arguments: { file_id: "f1" } },
      { tool_slug: "GMAIL_SEND_EMAIL", arguments: { to: "ana@example.com" } },
    ]);
    expect(found.map(({ look }) => [look?.slug, look?.input, look?.account])).toEqual([
      ["GMAIL_FETCH_MESSAGE_BY_THREAD_ID", { thread_id: "t1" }, "gmail_a"],
      ["GOOGLECALENDAR_EVENTS_GET", { event_id: "e1", calendar_id: "work" }, undefined],
      [
        "GOOGLEDRIVE_GET_FILE_METADATA",
        { fileId: "f1", fields: "id,modifiedTime,trashed" },
        undefined,
      ],
    ]);
  });

  it("sees a new message in any order, and nothing in an answer that was cut off", () => {
    const answer = (...ids: string[]) =>
      JSON.stringify({ data: { messages: ids.map((messageId) => ({ messageId })) } });
    const before = readMarks(answer("a", "b"), ["messageId"]);
    expect(readMarks(answer("b", "a"), ["messageId"])).toBe(before);
    expect(readMarks(answer("a", "b", "c"), ["messageId"])).not.toBe(before);
    expect(readMarks(answer("a", "b").slice(0, -4), ["messageId"])).toBeUndefined();
    expect(readMarks("{}", ["messageId"])).toBeUndefined();
  });

  it("never touches a network path", () => {
    const own = join(folder, "a.txt");
    const input = { path: own, other: "\\\\evil.example\\share\\a", third: "//evil.example/a" };
    expect(pathTargets({ ...input, text: "hello" }).map(({ path }) => path)).toEqual([own]);
  });

  it("notices a commit in a repository", async () => {
    const git = (...args: string[]) => execFileSync("git", ["-C", folder, ...args]);
    git("init", "-q");
    const before = await readPath(folder);
    git(
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "x",
    );
    expect(await readPath(folder)).not.toBe(before);
    expect(await readPath(join(folder, "none"))).toBe("missing");
  });
});

describe("the fields of an app's action", () => {
  const PATCH = "GOOGLECALENDAR_PATCH_EVENT";
  const schemas = (fields: string[]) =>
    JSON.stringify({
      data: {
        tool_schemas: {
          [PATCH]: {
            tool_slug: PATCH,
            input_schema: { properties: Object.fromEntries(fields.map((name) => [name, {}])) },
          },
        },
      },
    });
  /** A bot that first uses a made-up field name, and then the right one. */
  async function move(lookup: () => string) {
    const inputSchema = { type: "object", properties: {} };
    const answers: string[] = [];
    const called: string[] = [];
    const source = {
      list: async (): Promise<ToolInfo[]> => [
        { name: "COMPOSIO_MULTI_EXECUTE_TOOL", description: "Runs.", inputSchema, changes: true },
        { name: "COMPOSIO_GET_TOOL_SCHEMAS", description: "Looks.", inputSchema, changes: false },
      ],
      call: async (name: string, input: Record<string, unknown>) => {
        called.push(JSON.stringify(input));
        return { text: name === "COMPOSIO_GET_TOOL_SCHEMAS" ? lookup() : "{}" };
      },
      close: async () => {},
    };
    const server = start(
      async function* ({ tools }) {
        for (const field of ["start_datetime", "start_time"]) {
          const given = { event_id: "e1", [field]: "2027-01-02T16:00:00" };
          const input = { tools: [{ tool_slug: PATCH, arguments: given }] };
          const answer = await tools?.call("composio_COMPOSIO_MULTI_EXECUTE_TOOL", input);
          answers.push(answer?.text ?? "");
        }
        yield "Reply.";
      },
      ":memory:",
      undefined,
      async () => source,
    );
    const { api } = server;
    const botId = await server.addBot("Pip");
    const { id } = await api.tools.add({ name: "composio", kind: "mcp", target: COMPOSIO.address });
    await api.tools.refresh({ id });
    await api.tools.setBot({ id, botId, on: true });
    const { id: threadId } = await api.threads.create({ title: "Pip", botIds: [botId] });
    await api.messages.send({ threadId, text: "Move it to 16:00" });
    await server.settled(threadId);
    const { messages } = await api.messages.list({ threadId });
    const cards = messages.flatMap(({ actions }) =>
      actions.map(({ input }) => JSON.stringify(input)),
    );
    return { answers, cards, called };
  }

  it("are checked before the owner is asked, and the bot is told the right ones", async () => {
    const { answers, cards } = await move(() => schemas(["event_id", "start_time", "end_time"]));
    expect(answers[0]).toContain(`${PATCH} has no start_datetime. It takes: event_id, start_time`);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toContain("start_time");
  });

  it.each([
    ["is no list", () => "Try later."],
    ["lists no fields", () => schemas([])],
    [
      "fails",
      () => {
        throw new Error("No network.");
      },
    ],
  ])("leave the decision to the owner when the answer %s", async (_, lookup) => {
    const { cards, called } = await move(lookup);
    expect(cards[0]).toContain("start_datetime");
    expect(called.some((input) => input.includes("start_datetime"))).toBe(false);
  });
});

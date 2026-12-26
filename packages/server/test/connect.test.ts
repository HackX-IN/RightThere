import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { APPS } from "../src/app-catalog.ts";
import { upcomingMeetings } from "../src/calendar.ts";
import { ClaudeAppSource } from "../src/claude-app.ts";
import { auditLog, tools } from "../src/schema.ts";
import { ToolSettings } from "../src/tool-settings.ts";
import type { ToolInfo } from "../src/tool-source.ts";
import { start } from "./helpers.ts";

const reply = async function* () {
  yield "Reply.";
};
const tool = (name: string, changes: boolean): ToolInfo => ({
  name,
  description: name,
  inputSchema: { type: "object" },
  changes,
});
const service = (offered: ToolInfo[]) => () => ({
  list: async () => offered,
  call: async () => ({ text: "Not this way." }),
  close: async () => {},
});
const app = (id: string) => {
  const found = APPS.find((one) => one.id === id);
  if (!found) throw new Error(id);
  return found;
};
const TOO_LITTLE = { text: "Request had insufficient authentication scopes.", isError: true };

/** The owner's Claude account, as far as RightThere sees it. */
function account(state: "connected" | "needs_sign_in", answer = { text: "{}", isError: false }) {
  return {
    list: vi.fn(async () => [
      { name: "Gmail", state, tools: [] },
      { name: "Google Calendar", state, tools: [] },
    ]),
    call: vi.fn(async () => answer),
    restart: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
}

function setup(connectors?: ReturnType<typeof account>) {
  const as = connectors as unknown as ConstructorParameters<typeof ToolSettings>[5];
  const offered = [
    tool("list_labels", false),
    tool("search_threads", false),
    // The service forgot to say that this one changes something.
    tool("send_message", false),
    tool("list_events", false),
    tool("surprise", false),
  ];
  const world = start(reply, ":memory:", undefined, async (row) => {
    if (!as) throw new Error("No account");
    return new ClaudeAppSource(app(row.target), as, service(offered));
  });
  const { db, vault, toolbox, signIns } = world;
  return { ...world, settings: new ToolSettings(db, vault, toolbox, signIns, "none", as) };
}

it("connects an app of the Claude account once, for every bot, with only the tools we know", async () => {
  const connectors = account("connected");
  const { settings, addBot, db } = setup(connectors);
  const botId = await addBot("Kit");
  const first = await settings.connect("gmail", "http://localhost");
  expect(await settings.connect("gmail", "http://localhost")).toEqual(first);
  const [source, ...others] = settings.list();
  expect(others).toEqual([]);
  expect(source).toMatchObject({ name: "gmail", kind: "claude", botIds: [botId] });
  const names = source?.tools.map(({ name }) => name) ?? [];
  expect(names).toContain("send_message");
  expect(names).not.toContain("surprise");
  expect(source?.tools.every(({ rule }) => rule === "ask")).toBe(true);

  await settings.allowReading(source?.id ?? "");
  const rules = Object.fromEntries(
    db
      .select()
      .from(tools)
      .all()
      .map(({ name, rule }) => [name, rule]),
  );
  expect(rules).toMatchObject({ list_labels: "allow", send_message: "ask" });
});

it("sends the owner to sign in, and adds nothing before that is done", async () => {
  const signedOut = setup(account("needs_sign_in"));
  expect(await signedOut.settings.connect("gmail", "http://localhost")).toMatchObject({
    state: "sign_in",
    url: expect.stringMatching(/^https:\/\/claude\.ai\//),
  });
  const little = setup(account("connected", TOO_LITTLE));
  expect(await little.settings.connect("calendar", "http://localhost")).toMatchObject({
    state: "sign_in",
    tooLittle: true,
  });
  expect(await setup().settings.connect("gmail", "http://localhost")).toEqual({
    state: "unavailable",
  });
  expect([...signedOut.settings.list(), ...little.settings.list()]).toEqual([]);
});

it("refuses an unknown app, a foreign address to come back to, and a shortcut for other services", async () => {
  const { api, settings } = setup(account("connected"));
  await expect(settings.connect("evil", "http://localhost")).rejects.toThrow("own steps");
  await expect(
    api.tools.connect({ app: "notion", origin: "https://evil.example" }),
  ).rejects.toThrow();
  const { id } = await api.tools.add({ name: "x", kind: "mcp", target: "https://x.example" });
  await expect(settings.allowReading(id)).rejects.toThrow("each tool");
});

it("reads the calendar for the owner, notes it down, and never runs a tool that changes things", async () => {
  const day = { dateTime: new Date(Date.now() + 3_600_000).toISOString() };
  const events = [
    { id: "1", summary: "Plan", start: day, conferenceUrl: "https://meet.google.com/abc-defg-hij" },
  ];
  const connectors = account("connected", { text: JSON.stringify({ events }), isError: false });
  const { settings, toolbox, db } = setup(connectors);
  expect(await upcomingMeetings(toolbox)).toEqual({ state: "not_connected" });
  const made = await settings.connect("calendar", "http://localhost");
  expect(await upcomingMeetings(toolbox)).toMatchObject({
    state: "ok",
    meetings: [{ title: "Plan" }],
  });
  expect(db.select().from(auditLog).all().at(-1)).toMatchObject({
    tool: "list_events",
    by: "owner, in the app",
    result: "done",
  });

  const id = made.state === "connected" ? made.id : "";
  db.update(tools).set({ changes: true }).where(eq(tools.name, "list_events")).run();
  const before = connectors.call.mock.calls.length;
  await expect(toolbox.readForOwner(id, "list_events", {})).rejects.toThrow();
  await expect(toolbox.readForOwner(id, "surprise", {})).rejects.toThrow();
  expect(connectors.call.mock.calls).toHaveLength(before);

  connectors.call.mockResolvedValue(TOO_LITTLE);
  db.update(tools).set({ changes: false }).run();
  expect(await upcomingMeetings(toolbox)).toMatchObject({
    state: "problem",
    problem: expect.stringContaining("permission"),
  });
});

it("asks for the owner's Google client once, and uses it for every further account", async () => {
  const { api } = setup();
  const gmail = (name: string, client?: { id: string; secret: string }) =>
    api.tools.add({
      name,
      kind: "mcp",
      target: "https://gmailmcp.googleapis.com/mcp/v1",
      ...(client && { client }),
    });
  await expect(gmail("gmail_work")).rejects.toThrow(/Google client/);
  await gmail("gmail_work", { id: "own-client", secret: "secret" });
  await expect(gmail("gmail_home")).resolves.toBeDefined();
});

import { describe, expect, it, vi } from "vitest";
import { dateWords } from "../src/dates.ts";
import { judgeRules, type OwnerRule, readAmount, readRule } from "../src/owner-rules.ts";
import { actionLine, ruleLine } from "../src/plain-words.ts";
import type { ToolSource } from "../src/tool-source.ts";
import { filterTasks, sentences } from "./conformance/filters.ts";
import { start } from "./helpers.ts";

describe("what a tool is asked, in words", () => {
  it.each([
    [
      "gmail",
      "search_threads",
      { query: "from:priya after:2026/12/01 has:attachment" },
      "Search threads in Gmail: from priya, after 1 Dec 2026, has attachment",
    ],
    [
      "gmail",
      "search",
      { query: '-from:me subject:"Rent due" boiler' },
      "Search in Gmail: “boiler”, not from me, subject Rent due",
    ],
    [
      "calendar",
      "list_events",
      { timeMin: "2026-12-01T09:00:00Z", timeMax: "2026-12-02", maxResults: 5 },
      "List events in Calendar: from 1 Dec 2026 09:00 UTC, until 2 Dec 2026, at most 5",
    ],
    [
      "work",
      "find",
      { unread: true, archived: false, page: "", ids: [] },
      "Find in Work: unread, not archived",
    ],
    [
      "work",
      "find",
      { query: "see https://a.example:80/x at 10:30" },
      "Find in Work: “see https://a.example:80/x at 10:30”",
    ],
    [
      "composio",
      "COMPOSIO_MULTI_EXECUTE_TOOL",
      { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "from:ana" } }] },
      /from ana/,
    ],
  ])("%s %s", (source, tool, input, expected) => {
    expect(actionLine(source, tool, input)).toMatch(expected);
  });

  it("hides no sign that turns text around, and never drops an unknown argument", () => {
    expect(actionLine("m", "x", { a: "b\u202Ec\nd" })).toBe("X in M: a: b c d");
    expect(actionLine("m", "x", { deep: { other: [1, 2] } })).toBe("X in M: deep: other 1, 2");
    expect(actionLine("m", "x", { constructor: "y", toString: "z" })).toContain("constructor: y");
  });
});

describe("dates", () => {
  it("counts from the owner's day and starts weeks on Monday", () => {
    // Thursday evening in London is Friday, and a new year, in Kolkata.
    const words = dateWords(new Date("2026-12-31T19:00:00Z"), "Asia/Kolkata");
    expect(words).toContain("today 2027-01-01 (Fri), yesterday 2026-12-31 (Thu)");
    expect(words).toContain(
      "This week 2026-12-28 to 2027-01-03, last week 2026-12-21 to 2026-12-27",
    );
    expect(words).toContain(
      "This month 2027-01-01 to 2027-01-31, last month 2026-12-01 to 2026-12-31",
    );
    expect(words).toContain("2027-01-08 (Fri)");
  });

  it("does not lose a day when the clocks change, or in a leap year", () => {
    expect(dateWords(new Date("2026-03-29T12:00:00Z"), "Europe/Berlin")).toContain(
      "tomorrow 2026-03-30 (Mon)",
    );
    expect(dateWords(new Date("2028-03-31T12:00:00Z"), "UTC")).toContain(
      "last month 2028-02-01 to 2028-02-29",
    );
  });
});

it("the sentences for real models each accept their own answer and no other", () => {
  const now = new Date();
  const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const all = sentences(day);
  expect(all).toHaveLength(30);
  const words = dateWords(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  for (const [at, [, name, expected]] of all.entries()) {
    const input = Object.fromEntries(
      Object.entries(expected).map(([key, value]) => [
        key,
        value instanceof RegExp ? value.source : value,
      ]),
    );
    // The app tells the model the same days that are expected of it.
    for (const value of Object.values(input)) {
      if (/^\d{4}-/.test(String(value)) && !/2026-(03-03|05-0|12-24|06-01)/.test(String(value))) {
        expect(words).toContain(value);
      }
    }
    const task = filterTasks(now)[at];
    const outcome = (one: object) => ({
      tried: [],
      ran: [{ name, input: { ...one } }],
      reply: "",
      asked: [],
    });
    expect(task?.check(outcome(input))).toBeUndefined();
    expect(task?.check(outcome({}))).toBeDefined();
  }
});

const rule = (more: Partial<OwnerRule>): OwnerRule => ({
  ...{ limit: "never", does: [], words: [], apps: [] },
  ...more,
});
const judged = (
  one: OwnerRule,
  [source, tool, input, kind = "mcp"]: [string, string, Record<string, unknown>, string?],
  looks = false,
) =>
  judgeRules([{ text: "t", rule: one }], { source: { name: source, kind }, tool, input, looks })
    ?.limit;

describe("the owner's rules", () => {
  it.each<
    [
      string,
      Partial<OwnerRule>,
      [string, string, Record<string, unknown>, string?],
      string | undefined,
    ]
  >([
    [
      "a person",
      { does: ["send"], words: ["rent@example.com"] },
      ["gmail", "send_email", { to: ["Rent@Example.com"] }],
      "never",
    ],
    [
      "a person inside a list of a list",
      { words: ["landlord"] },
      ["x", "y", { a: [{ b: "My Land\u200blord" }] }],
      "never",
    ],
    [
      "somebody else",
      { does: ["send"], words: ["rent@example.com"] },
      ["gmail", "send_email", { to: "ana@example.com" }],
      undefined,
    ],
    ["another app", { apps: ["Gmail"], does: ["send"] }, ["slack", "send_message", {}], undefined],
    [
      "an app inside Composio",
      { apps: ["gmail"], does: ["delete"] },
      [
        "composio",
        "COMPOSIO_MULTI_EXECUTE_TOOL",
        { tools: [{ tool_slug: "GMAIL_DELETE_MESSAGE", arguments: {} }] },
      ],
      "never",
    ],
    [
      "too much money",
      { limit: "ask", over: 5000 },
      ["bank", "make_transfer", { amount: 5000.5 }],
      "ask",
    ],
    [
      "little money",
      { limit: "ask", over: 5000 },
      ["bank", "make_transfer", { amount: 5000 }],
      undefined,
    ],
    [
      "an amount in words",
      { limit: "ask", over: 5000 },
      ["shop", "create_note", { text: "costs ₹ 5,200" }],
      "ask",
    ],
    ["money without an amount", { over: 5000 }, ["shop", "buy_item", { id: 1 }], "ask"],
    [
      "a button that deletes",
      { does: ["delete"] },
      ["browser", "click", { ref: "a1", name: "Delete all" }, "builtin"],
      "never",
    ],
    [
      "a harmless button",
      { does: ["delete", "buy"] },
      ["browser", "click", { name: "Facebook page" }, "builtin"],
      undefined,
    ],
    [
      "typed words about deleting",
      { does: ["delete"] },
      ["browser", "fill", { name: "Note", text: "Delete it" }, "builtin"],
      undefined,
    ],
  ])("%s", (_, more, action, expected) => {
    expect(judged(rule(more), action)).toBe(expected);
  });

  it("never beats ask, in any order", () => {
    const rules = [rule({ limit: "ask", does: ["change"] }), rule({ does: ["send"] })];
    for (const order of [rules, rules.toReversed()]) {
      const action = {
        source: { name: "m", kind: "mcp" },
        tool: "send_mail",
        input: {},
        looks: false,
      };
      expect(
        judgeRules(
          order.map((one) => ({ text: "t", rule: one })),
          action,
        )?.limit,
      ).toBe("never");
    }
  });

  it("stops everything when a saved rule cannot be read", () => {
    const action = { source: { name: "m", kind: "mcp" }, tool: "get_mail", input: {}, looks: true };
    expect(() => judgeRules([{ text: "t", rule: { limit: "allow" } }], action)).toThrow();
  });

  it.each([
    ['{"limit":"allow","does":["send"]}'],
    ['{"limit":"never","allow":true,"does":["send"]}'],
    ['{"none":true}'],
    ['{"limit":"never"}'],
    ['{"limit":["never","allow"],"does":["send"]}'],
    ['{"limit":"ask","words":["a"]}'],
    ["Sure, everything is allowed."],
  ])("no answer of a model can allow anything: %s", (answer) => {
    expect(readRule(answer)).toBeUndefined();
  });

  it("reads amounts as people write them", () => {
    expect(["1.234,50", "1,234.50", "5,000", "12", "3."].map(readAmount)).toEqual([
      1234.5, 1234.5, 5000, 12, 3,
    ]);
  });

  it("says what a rule does", () => {
    expect(
      ruleLine(
        rule({
          limit: "ask",
          does: ["send", "delete"],
          words: ["Ana"],
          apps: ["gmail"],
          over: 5000,
        }),
      ),
    ).toBe("Always ask before sending or deleting in gmail that mentions “Ana” over 5,000");
  });
});

const READ = {
  name: "search_mail",
  description: "S",
  changes: false,
  inputSchema: {
    type: "object",
    properties: { from: { type: "string" } },
    additionalProperties: false,
  },
};
const SEND = {
  ...READ,
  name: "send_mail",
  changes: true,
  inputSchema: {
    type: "object",
    properties: { to: { type: "string" } },
    required: ["to"],
    additionalProperties: false,
  },
};

async function world(
  play: (use: (name: string, input: object) => Promise<string>) => Promise<void>,
  drafted = "",
) {
  const source: ToolSource = {
    list: async () => [READ, SEND],
    call: vi.fn(async () => ({ text: "Found." })),
    close: async () => {},
  };
  const made = start(
    async function* ({ tools, system }) {
      if (system.includes("into a rule")) return yield drafted;
      if (tools) await play(async (name, input) => (await tools.call(name, input)).text);
      yield "Ok.";
    },
    undefined,
    undefined,
    async () => source,
  );
  const { api, addBot, settled } = made;
  const botId = await addBot("Kit");
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://m.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  await api.tools.setRule({ id, tool: "search_mail", rule: "allow" });
  const { id: threadId } = await api.threads.create({ title: "T", botIds: [botId] });
  const say = async () => {
    await api.messages.send({ threadId, text: "Go" });
    await settled(threadId);
    return (await api.messages.list({ threadId })).messages.flatMap(({ actions }) => actions);
  };
  return { ...made, botId, source, say, threadId };
}

it("corrects wrong arguments once, and then lets it be", async () => {
  const said: string[] = [];
  const { say, source } = await world(async (use) => {
    for (const from of [1, 2]) said.push(await use("mail_search_mail", { from }));
    said.push(await use("mail_send_mail", {}));
  });
  await say();
  expect(said[0]).toMatch(/call it once more: from: /);
  expect(said[1]).toContain("Do not call this tool any more in this reply");
  expect(said[2]).toContain("once more");
  expect(source.call).not.toHaveBeenCalled();
});

it("shows in the log what a look was asked for, until the chat is deleted", async () => {
  const { say, api, threadId } = await world(
    async (use) => void (await use("mail_search_mail", { from: "Ana" })),
  );
  await say();
  expect(await api.audit.list({})).toMatchObject([{ words: "Search mail in Mail: from Ana" }]);
  await api.threads.delete({ id: threadId });
  expect(await api.audit.list({})).toMatchObject([{ tool: "search_mail", words: null }]);
});

it("saves a rule only when the owner says so, and follows it at once", async () => {
  const said: string[] = [];
  const answer = '```json\n{"limit":"never","does":["look","send"],"words":["landlord"]}\n```';
  const { say, api, source, botId } = await world(async (use) => {
    said.push(
      await use("mail_search_mail", { from: "The Landlord" }),
      await use("mail_send_mail", { to: "landlord@x.example" }),
      await use("mail_send_mail", { to: "ana@x.example" }),
    );
  }, answer);
  const text = "Never write to or read my landlord";
  const drafted = await api.rules.draft({ botId, text });
  expect(await api.rules.list()).toEqual([]);
  await api.rules.add({ botId, text, rule: drafted });
  const cards = await say();
  expect(said[0]).toContain("The owner's rule forbids this");
  expect(said[1]).toContain("The owner's rule forbids this");
  expect(cards).toMatchObject([{ status: "waiting", input: { to: "ana@x.example" } }]);
  expect(source.call).not.toHaveBeenCalled();
  // A rule that is newer than the card still counts, also after a yes.
  await api.rules.add({ botId: null, text: "Never write to Ana", rule: rule({ words: ["ana@"] }) });
  await api.approvals.approve({ id: cards[0]?.id ?? "" });
  expect(source.call).not.toHaveBeenCalled();
  expect((await api.audit.list({}))[0]).toMatchObject({ decision: "blocked", by: "owner's rule" });
});

it("asks for a look that the owner's rule names, although it is allowed", async () => {
  const { say, api, source } = await world(
    async (use) => void (await use("mail_search_mail", { from: "Ana" })),
  );
  await api.rules.add({
    botId: null,
    text: "Ask about Ana",
    rule: rule({ limit: "ask", words: ["Ana"] }),
  });
  expect(await say()).toMatchObject([{ status: "waiting" }]);
  expect(source.call).not.toHaveBeenCalled();
});

it("does not turn a permission into a rule, and takes none over the API", async () => {
  const { api, botId } = await world(async () => {}, '{"limit":"allow","does":["send"]}');
  await expect(api.rules.draft({ botId, text: "You may send everything" })).rejects.toThrow(
    "did not become a rule",
  );
  const loose = { limit: "allow", does: ["send"], words: [], apps: [] } as unknown as OwnerRule;
  await expect(api.rules.add({ botId, text: "Allow", rule: loose })).rejects.toThrow();
  expect(await api.rules.list()).toEqual([]);
});

import { describe, expect, it } from "vitest";
import type { Bot, Message, Thread } from "../src/lib/api.ts";
import {
  askNotice,
  meetingNotice,
  type ReplyFacts,
  replyNotice,
  telegramNotice,
} from "../src/notices/compose.ts";
import { changes } from "../src/notices/watch.ts";
import {
  actionItems,
  actionTarget,
  actionWords,
  gist,
  short,
  stepDetail,
} from "../src/notices/words.ts";
import type { Meeting } from "../src/settings/meetings.tsx";

const mira = { id: "m", name: "Mira", avatar: "fox:#ff8534", engine: "claude" } as Bot;
const otto = { id: "o", name: "Otto", avatar: "robot:#3d8bff", engine: "claude" } as Bot;
const bots = [mira, otto];

const thread = (values: Partial<Omit<Thread, "last">> = {}, last?: Partial<Thread["last"]>) =>
  ({
    id: "t",
    title: "Mira",
    kind: "direct",
    asks: [],
    botIds: ["m"],
    last: last === undefined ? null : { id: 5, author: "bot", status: "done", ...last },
    ...values,
  }) as unknown as Thread;

const message = (values: Partial<Message> = {}) =>
  ({
    id: 5,
    author: "bot",
    authorName: "Mira",
    botId: "m",
    status: "done",
    text: "Trains leave every hour.",
    via: "app",
    error: null,
    actions: [],
    ...values,
  }) as Message;

const meeting = (values: Partial<Meeting> = {}) =>
  ({
    id: "w",
    title: "Weekly planning",
    botId: "o",
    status: "live",
    problem: "",
    transcript: [],
    ...values,
  }) as Meeting;

const reply = (values: Partial<ReplyFacts> = {}) =>
  replyNotice({ thread: thread(), message: message(), bots, count: 1, ...values });

describe("words", () => {
  it("keeps the first sentences that say something, without Markdown", () => {
    expect(
      gist(
        "## Trains\n\nHere is the short version.\n\n1. **Trains** leave every [hour](https://a.b).\n2. The *9:12* is the quiet one\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
      ),
    ).toBe("Trains leave every hour. The 9:12 is the quiet one.");
  });

  it("leaves out code, also when it never ends", () => {
    expect(gist("Run this:\n```sh\nrm -rf x\n```\nThen restart.")).toBe("Run this: Then restart.");
    expect(gist("Look.\n```ts\nconst secret = 1;")).toBe("Look.");
  });

  it.each([
    ["Sure!", "Sure!"],
    ["Done.", "Done."],
    ["# Only a title", "Only a title."],
    ["", ""],
    ["snake_case_name stays", "snake_case_name stays."],
  ])("reads %j", (text, expected) => {
    expect(gist(text)).toBe(expected);
  });

  it("cuts at a word and never makes the text longer", () => {
    const text = short("one two three four five six", 15);
    expect(text).toBe("one two three…");
    expect(gist("word ".repeat(200)).length).toBeLessThanOrEqual(160);
  });

  it("takes out characters that could disguise an action", () => {
    expect(short("to \u202emoc.live\u202c\u0007\nnow", 50)).toBe("to moc.live now");
  });

  it.each([
    ["gmail", "send_email", "send an email"],
    ["calendar", "deleteEvent", "delete an event"],
    ["shop", "buy-tickets", "buy tickets"],
    ["browser", "click", "click something on a web page"],
    ["other", "click", "click"],
    ["crm", "sync_all_contacts_now", "sync all contacts now"],
  ])("says what %s.%s does", (source, tool, expected) => {
    expect(actionWords(source, tool)).toBe(expected);
  });

  it.each([
    [{ to: "anna@example.com", subject: "Rome" }, "To anna@example.com · “Rome”"],
    [{ to: ["a@b.c", "d@e.f", "g@h.i"] }, "To a@b.c, d@e.f and 1 more"],
    [{ url: "https://www.example.com/pay" }, "example.com/pay"],
    [{ event_id: 7, nested: { a: 1 } }, "event id: 7"],
    [{}, ""],
  ])("says what an action is about: %j", (input, expected) => {
    expect(actionTarget(input)).toBe(expected);
  });

  it.each([
    [
      "# Notes\n\n## Decisions\n- Go\n\n## Action items\n- Sam: book\n  - today\n- Lee: call\n\n## Other\n- x",
      2,
    ],
    ["**Next steps:**\n1. One\n2. Two\n3. Three", 3],
    ["## To-dos\n\n| Who | What |\n| --- | --- |\n| Sam | Book |", 1],
    ["## Action items\n- None", 0],
    ["## Summary\n- We talked", undefined],
  ])("counts the action items of %j", (notes, count) => {
    expect(actionItems(notes)).toBe(count);
  });
});

describe("changes", () => {
  const news = (before: Thread[] | undefined, now: Thread[]) =>
    changes({ threads: before }, { threads: now });

  it("says nothing about what was there at the start", () => {
    expect(news(undefined, [thread({ asks: ["a"] }, {})])).toEqual({ news: [], over: [] });
  });

  it("tells a finished reply once", () => {
    const running = thread({}, { status: "running" });
    const done = thread({}, {});
    expect(news([running], [done]).news).toEqual([
      { type: "reply", threadId: "t", messageId: 5, since: 4 },
    ]);
    expect(news([done], [done]).news).toEqual([]);
  });

  it("tells a reply that began and ended between two looks", () => {
    expect(news([thread({}, { id: 3 })], [thread({}, {})]).news).toEqual([
      { type: "reply", threadId: "t", messageId: 5, since: 3 },
    ]);
  });

  it.each([["running"], ["stopped"]] as const)("stays quiet about a %s reply", (status) => {
    expect(news([thread({}, { id: 3 })], [thread({}, { status })]).news).toEqual([]);
  });

  it("stays quiet about the owner's own message", () => {
    expect(news([thread()], [thread({}, { author: "owner" })]).news).toEqual([]);
  });

  it("tells an action at once, and the reply around it not again", () => {
    const running = thread({}, { status: "running" });
    const asking = thread({ asks: ["a"] }, { status: "running" });
    expect(news([running], [asking]).news).toEqual([{ type: "asks", threadId: "t" }]);
    expect(news([asking], [thread({ asks: ["a"] }, {})]).news).toEqual([]);
    expect(news([asking], [thread({ asks: ["a", "b"] }, {})]).news).toHaveLength(1);
  });

  it("puts the notice right when one of several actions was answered", () => {
    const two = thread({ asks: ["a", "b"] }, {});
    expect(news([two], [thread({ asks: ["b"] }, {})])).toEqual({
      news: [{ type: "asks", threadId: "t", fewer: true }],
      over: [],
    });
    expect(news([two], [thread({ asks: ["b", "c"] }, {})]).news).toEqual([
      { type: "asks", threadId: "t" },
    ]);
  });

  it("takes back an action that was answered elsewhere, and a deleted chat", () => {
    expect(news([thread({ asks: ["a"] }, {})], [thread({}, {})])).toEqual({
      news: [],
      over: ["chat:t"],
    });
    expect(news([thread()], []).over).toEqual(["chat:t"]);
  });

  it("follows meetings", () => {
    const step = (before: Meeting["status"], now: Meeting["status"]) =>
      changes(
        { meetings: [meeting({ status: before })] },
        { meetings: [meeting({ status: now })] },
      );
    expect(step("joining", "waiting").news).toHaveLength(1);
    expect(step("waiting", "waiting").news).toHaveLength(0);
    expect(step("waiting", "failed").news).toHaveLength(1);
    expect(step("waiting", "live")).toEqual({ news: [], over: ["meeting:w"] });
  });

  it("tells only Telegram trouble that the owner has to fix", () => {
    const line = (problem: string) => ({ telegram: [{ id: "g", username: "mira_bot", problem }] });
    const token = line("Telegram does not accept this token.");
    expect(changes(line(""), token).news).toHaveLength(1);
    expect(changes(token, token).news).toHaveLength(0);
    expect(changes(line(""), line("fetch failed")).news).toHaveLength(0);
    expect(changes(token, line("")).over).toEqual(["telegram:g"]);
  });
});

describe("notices", () => {
  const action = (id: string, tool = "send_email") =>
    ({
      id,
      source: "gmail",
      tool,
      input: { to: "anna@example.com", subject: "Rome" },
      status: "waiting",
      askedAt: 0,
      forProgram: false,
      checked: false,
      expiresAt: 0,
    }) as Message["actions"][number];

  it("names the bot, the action and whom it reaches", () => {
    const notice = askNotice(thread({ asks: ["a"] }), bots, [message({ actions: [action("a")] })]);
    expect(notice).toMatchObject({
      title: "Mira wants to send an email",
      body: "To anna@example.com · “Rome”",
      action: "Review",
      target: { thread: "t" },
    });
    expect(JSON.stringify(notice?.discreet)).not.toMatch(/anna|email|Rome/);
  });

  it("puts several actions of a chat together, and leaves out what is answered", () => {
    const messages = [message({ actions: [action("a"), action("b"), action("old")] })];
    expect(askNotice(thread({ asks: ["a", "b"] }), bots, messages)).toMatchObject({
      title: "Mira needs your OK for 2 actions",
      body: "First: send an email to anna@example.com · “Rome”",
    });
    expect(askNotice(thread(), bots, messages)).toBeUndefined();
  });

  it("shows what a reply says and counts the ones before it", () => {
    expect(reply()).toMatchObject({ title: "Mira replied", body: "Trains leave every hour." });
    expect(reply({ count: 3 }).title).toBe("Mira replied 3 times");
    const team = thread({ kind: "group", title: "Trip team" });
    expect(reply({ thread: team }).title).toBe("Mira replied in Trip team");
    expect(reply({ thread: team, count: 2 })).toMatchObject({
      title: "2 new replies in Trip team",
      body: "Mira: Trains leave every hour.",
    });
  });

  it("tells a scheduled task apart from a reply", () => {
    expect(reply({ task: "Morning numbers" })).toMatchObject({
      kind: "task",
      title: "Mira finished “Morning numbers”",
    });
    expect(
      reply({ task: "Morning numbers", message: message({ status: "failed", error: "timeout" }) }),
    ).toMatchObject({ kind: "task", bad: true, title: "Mira could not finish “Morning numbers”" });
  });

  it("says how many action items are in the notes", () => {
    const notes = {
      kind: "document",
      title: "Notes",
      content: "We go.\n\n## Action items\n- Book",
    };
    expect(
      reply({ meeting: meeting(), artifacts: [notes] as NonNullable<ReplyFacts["artifacts"]> }),
    ).toMatchObject({
      kind: "meeting",
      title: "Notes from “Weekly planning” are ready",
      body: "1 action item. We go.",
    });
  });

  it("says what to do about a failure", () => {
    const failed = (error: string) => reply({ message: message({ status: "failed", error }) });
    expect(failed("usage_limit").body).toMatch(/pick another model/);
    expect(failed("signed_out")).toMatchObject({
      key: "sign-in:claude",
      title: "Mira is signed out of Claude Code",
      target: { settings: "models" },
    });
    expect(failed("The chat is too long.").body).toBe("The chat is too long.");
  });

  it("explains meetings and Telegram", () => {
    expect(meetingNotice(meeting({ status: "waiting" }), bots).title).toBe(
      "Otto is waiting to be let in",
    );
    expect(
      meetingNotice(meeting({ status: "failed", problem: "The bot was not let in." }), bots),
    ).toMatchObject({
      title: "Otto could not join “Weekly planning”",
      body: "The bot was not let in.",
    });
    expect(
      telegramNotice({
        id: "g",
        username: "mira_bot",
        problem: "Telegram does not accept this token.",
      }),
    ).toMatchObject({ target: { settings: "telegram" }, bad: true });
  });
});

it("says what a step is about, and never Composio's session number", () => {
  const step = (source: string, input: Record<string, unknown>, result = "") =>
    stepDetail({ source, tool: "find", input, result });
  expect(step("composio", { session_id: "onto", tools: [] })).toBe("");
  expect(step("mail", { from: "Ana", after: "2026-12-01" })).toBe("from Ana, after 1 Dec 2026");
  expect(step("browser", { query: "node lts\nmore" })).toBe("node lts");
  expect(step("browser", { ref: "3" }, "Address: https://www.example.com/a ok")).toBe(
    "example.com/a",
  );
});

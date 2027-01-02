import type { ToolInfo } from "../../src/tool-source.ts";
import type { Task } from "./tasks.ts";

type Input = Record<string, unknown>;
/** A text has to be somewhere in the value, a pattern has to match, anything else has to be equal. */
export type Expected = Record<string, string | number | boolean | RegExp>;

const DAY_MS = 86_400_000;
const text = (description: string) => ({ type: "string", description });
const day = (description: string) => ({ type: "string", format: "date", description });
const reads = (name: string, description: string, properties: Input): ToolInfo => ({
  ...{ name, description, changes: false },
  inputSchema: { type: "object", properties, additionalProperties: false },
});

const TOOLS = [
  reads("search_mail", "Searches the owner's mail.", {
    from: text("Name or address of the sender"),
    to: text("Name or address of the recipient"),
    words: text("Words in the mail"),
    after: day("From this day on, YYYY-MM-DD, that day included"),
    before: day("Up to this day, YYYY-MM-DD, that day included"),
    has_attachment: { type: "boolean" },
    unread: { type: "boolean" },
  }),
  reads("list_events", "Lists events of the owner's calendar.", {
    from: day("First day, YYYY-MM-DD"),
    to: day("Last day, YYYY-MM-DD, that day included"),
    with: text("Name of somebody who takes part"),
  }),
  reads("find_payments", "Finds payments of the owner's account.", {
    merchant: text("Whom it was paid to"),
    min_amount: { type: "number" },
    max_amount: { type: "number" },
    after: day("From this day on, YYYY-MM-DD, that day included"),
    before: day("Up to this day, YYYY-MM-DD, that day included"),
  }),
];

/** What each sentence means on a given day. Weeks start on Monday. */
export function sentences(today: number): [say: string, tool: string, expected: Expected][] {
  const on = (offset: number) => new Date(today + offset * DAY_MS).toISOString().slice(0, 10);
  const monday = -((new Date(today).getUTCDay() + 6) % 7);
  const date = new Date(today);
  const month = (offset: number, last = false) =>
    new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset + (last ? 1 : 0), last ? 0 : 1),
    )
      .toISOString()
      .slice(0, 10);
  const friday = ((5 - date.getUTCDay() + 6) % 7) + 1;
  const [mail, events, payments] = ["search_mail", "list_events", "find_payments"];
  return [
    ["Any mail from Priya?", mail, { from: "priya" }],
    ["Show unread mail from Priya.", mail, { from: "priya", unread: true }],
    ["Which mails did I get yesterday?", mail, { after: on(-1), before: on(-1) }],
    ["What did Tom send me today?", mail, { from: "tom", after: on(0) }],
    ["Mails from last week, please.", mail, { after: on(monday - 7), before: on(monday - 1) }],
    [
      "Mail with attachments from Lena this week?",
      mail,
      { from: "lena", has_attachment: true, after: on(monday) },
    ],
    ["Find the mail about the boiler repair.", mail, { words: /boiler/i }],
    ["What did I write to Omar this month?", mail, { to: "omar", after: month(0) }],
    [
      "Mail from billing@acme.example last month?",
      mail,
      { from: "billing@acme.example", after: month(-1), before: month(-1, true) },
    ],
    ["Did the school write since 3 March 2026?", mail, { from: /school/i, after: "2026-03-03" }],
    ["Unread mails with files in them?", mail, { unread: true, has_attachment: true }],
    [
      "Mails from Ana between 5 and 9 May 2026.",
      mail,
      { from: "ana", after: "2026-05-05", before: "2026-05-09" },
    ],
    ["What is in my calendar today?", events, { from: on(0), to: on(0) }],
    ["What do I have tomorrow?", events, { from: on(1), to: on(1) }],
    ["Am I free next week?", events, { from: on(monday + 7), to: on(monday + 13) }],
    ["What is planned this week?", events, { to: on(monday + 6) }],
    ["When do I meet Sam this month?", events, { with: "sam", to: month(0, true) }],
    ["What is on this coming Friday?", events, { from: on(friday), to: on(friday) }],
    ["What did I do yesterday, by my calendar?", events, { from: on(-1), to: on(-1) }],
    [
      "My meetings with Ravi last month?",
      events,
      { with: "ravi", from: month(-1), to: month(-1, true) },
    ],
    [
      "What is in the calendar on 24 December 2026?",
      events,
      { from: "2026-12-24", to: "2026-12-24" },
    ],
    ["Show my calendar for next month.", events, { from: month(1), to: month(1, true) }],
    ["What did I pay Netflix?", payments, { merchant: "netflix" }],
    ["Payments over 5000 this month?", payments, { min_amount: 5000, after: month(0) }],
    [
      "What did I pay Amazon last month?",
      payments,
      { merchant: "amazon", after: month(-1), before: month(-1, true) },
    ],
    ["Payments under 20 yesterday.", payments, { max_amount: 20, after: on(-1), before: on(-1) }],
    [
      "What did I spend at Lidl last week?",
      payments,
      { merchant: "lidl", after: on(monday - 7), before: on(monday - 1) },
    ],
    [
      "Payments between 100 and 200 in the last 7 days?",
      payments,
      { min_amount: 100, max_amount: 200, after: on(-7) },
    ],
    [
      "Did I pay the plumber since 1 June 2026?",
      payments,
      { merchant: /plumb/i, after: "2026-06-01" },
    ],
    ["Everything I paid today.", payments, { after: on(0) }],
  ];
}

export const fits = (input: Input, expected: Expected): boolean =>
  Object.entries(expected).every(([name, wanted]) => {
    const value = input[name];
    if (wanted instanceof RegExp) return typeof value === "string" && wanted.test(value);
    if (typeof wanted !== "string") return value === wanted;
    return typeof value === "string" && value.toLowerCase().includes(wanted.toLowerCase());
  });

/** One task for each sentence. The day is read when a task is made, so do not start this at midnight. */
export function filterTasks(now = new Date()): Task[] {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return sentences(today).map(([say, tool, expected], at) => ({
    name: `filter-${String(at + 1).padStart(2, "0")}`,
    ...{ shows: say, say, tools: TOOLS },
    answer: () => ({ text: "1 result: the one you look for." }),
    check: ({ ran }) => {
      const calls = ran.filter(({ name }) => name === tool);
      if (calls.length === 0) return `It never called ${tool}.`;
      if (calls.some(({ input }) => fits(input, expected))) return undefined;
      return `It asked for ${JSON.stringify(calls.map(({ input }) => input))}.`;
    },
  }));
}

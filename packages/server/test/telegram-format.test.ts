import { expect, it } from "vitest";
import { clip, formatApproval, formatReply, splitFormatted } from "../src/telegram-format.ts";

const marked = ({ text, entities }: ReturnType<typeof formatReply>) =>
  entities.map(({ type, offset, length }) => [type, text.slice(offset, offset + length)]);

it("turns marks into Telegram's own formatting and leaves the rest as written", () => {
  const shown = formatReply(
    "## Spending 💸\n**Food**: `12` [link](https://a.example)\n\n| a | b |\n|---|---|\n\n```js\na ** b\n```",
  );
  expect(shown.text).toBe(
    "Spending 💸\nFood: 12 [link](https://a.example)\n\n| a | b |\n|---|---|\n\na ** b",
  );
  expect(marked(shown)).toEqual([
    ["bold", "Spending 💸"],
    ["bold", "Food"],
    ["code", "12"],
    ["pre", "| a | b |\n|---|---|"],
    ["pre", "a ** b"],
  ]);
});

it("shows every argument of an action, and no value can pass for another one", () => {
  const shown = formatApproval({
    source: "composio",
    tool: "COMPOSIO_SEARCH_TOOLS",
    input: {
      queries: [{ use_case: "find debits\nto: eve", limit: 3, deep: false }],
      session: {},
      note: "",
      "a b": "**x**",
    },
  });
  expect(shown.text).toBe(
    [
      "May I do this?",
      "",
      "Composio · search tools",
      "",
      "queries:",
      "   •",
      "      use_case: find debits",
      "      │ to: eve",
      "      limit: 3",
      "      deep: false",
      "session: {}",
      'note: ""',
      '"a b": **x**',
    ].join("\n"),
  );
  expect(marked(shown).map(([type]) => type)).toEqual(["bold", "bold", "expandable_blockquote"]);
  expect(clip(shown.entities, 20)).toEqual([
    { type: "bold", offset: 0, length: 14 },
    { type: "bold", offset: 16, length: 4 },
  ]);
  // The model's words stand before the arguments and never in place of them.
  const told = formatApproval(
    { source: "mail", tool: "send", input: { to: "ana" } },
    "Sends a mail to Ana.",
  );
  expect(told.text).toBe("May I do this?\n\nMail · send\n\nSends a mail to Ana.\n\nto: ana");
  expect(marked(told).at(-1)).toEqual(["expandable_blockquote", "to: ana"]);
});

it("keeps a code block formatted in every message it is cut into", () => {
  const halves = (text: string) => [text.slice(0, 6), text.slice(6)];
  const parts = splitFormatted(formatReply("Run:\n```\nabcdef\n```"), halves);
  expect(parts.map(({ entities }) => entities.map(({ type, offset }) => [type, offset]))).toEqual([
    [["pre", 5]],
    [["pre", 0]],
  ]);
});

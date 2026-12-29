import { expect, it } from "vitest";
import { clip, formatApproval, formatReply } from "../src/telegram-format.ts";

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
  expect(marked(shown)).toEqual([
    ["bold", "May I do this?"],
    ["bold", "Composio · search tools"],
  ]);
  expect(clip(shown.entities, 20)).toEqual([
    { type: "bold", offset: 0, length: 14 },
    { type: "bold", offset: 16, length: 4 },
  ]);
});

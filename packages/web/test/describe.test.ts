import { expect, it } from "vitest";
import type { Thread } from "../src/lib/api.ts";
import { previewOf } from "../src/shell/describe.ts";

const thread = (preview: string, last: object = {}) =>
  ({
    kind: "direct",
    waiting: false,
    last: { author: "bot", authorName: "Pip", status: "done", preview, files: 0, ...last },
  }) as unknown as Thread;

it("keeps the words of a message and leaves out code and tables", () => {
  expect(previewOf(thread('Here **is** it.\n```js\nrun("hi")\n```\n| A | B |\n|---|---|'))).toBe(
    "Here is it.",
  );
  // The server cuts long texts, so a block may have no end.
  expect(previewOf(thread("Look:\n```python\nprint("))).toBe("Look:");
  expect(previewOf(thread("```js\na\n```"))).toBe("Sent code or a table");
  expect(previewOf(thread(""))).toBe("Sent an artifact");
});

it("says what the owner sent without words", () => {
  expect(previewOf(thread("Hello", { author: "owner" }))).toBe("You: Hello");
  expect(previewOf(thread("", { author: "owner", files: 2 }))).toBe("You sent a file");
});

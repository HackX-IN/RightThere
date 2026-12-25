import { expect, it } from "vitest";
import type { Thread } from "../src/lib/api.ts";
import { isUnread } from "../src/shell/unread.ts";

const thread = (author: string, status: string) =>
  ({ id: "a", last: { id: 5, author, status } }) as unknown as Thread;

it("marks a chat only for a finished answer that nobody has seen", () => {
  expect(isUnread(thread("bot", "done"), {})).toBe(true);
  expect(isUnread(thread("bot", "failed"), { a: 4 })).toBe(true);
  expect(isUnread(thread("bot", "done"), { a: 5 })).toBe(false);
  expect(isUnread(thread("bot", "running"), {})).toBe(false);
  expect(isUnread(thread("bot", "queued"), {})).toBe(false);
  expect(isUnread(thread("owner", "done"), {})).toBe(false);
  expect(isUnread({ id: "a", last: null } as unknown as Thread, {})).toBe(false);
});

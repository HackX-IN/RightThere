import { expect, test } from "vitest";
import { pieces } from "../src/voices.ts";

test("cuts text at sentence ends, the first piece short and no word lost", () => {
  const text = `Hi there. ${"This is a sentence of some length. ".repeat(12)}Version 5.5 is out!`;
  const parts = pieces(text.trim());
  expect(parts[0]).toBe("Hi there.");
  expect(parts.every((part) => part.length <= 220)).toBe(true);
  expect(parts.join(" ").replace(/\s+/g, " ")).toBe(text.trim());
  expect(pieces("")).toEqual([]);
});

test("cuts one very long sentence instead of dropping its end", () => {
  expect(pieces("a".repeat(500)).join("")).toHaveLength(500);
});

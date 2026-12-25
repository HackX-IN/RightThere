import { expect, it } from "vitest";
import { shortcutKey } from "../src/lib/keys.ts";

it("reads the letter, or its place where the keyboard has another alphabet", () => {
  expect(shortcutKey({ key: "K", code: "KeyK" })).toBe("k");
  expect(shortcutKey({ key: "л", code: "KeyK" })).toBe("k");
  // On a French keyboard the letter counts, not the place.
  expect(shortcutKey({ key: "a", code: "KeyQ" })).toBe("a");
  expect(shortcutKey({ key: "/", code: "Digit7" })).toBe("/");
});

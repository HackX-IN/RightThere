import { expect, it } from "vitest";
import { claimsToHaveAsked } from "../src/chat.ts";

it("knows a reply that waits for a yes it never asked for", () => {
  for (const text of [
    "Once you approve that step, I will reply with the number.",
    "I still need your approval to list them.",
  ]) {
    expect(claimsToHaveAsked(text, false)).toBe(true);
  }
  expect(claimsToHaveAsked("Once you approve of the plan, tell Sam.", false)).toBe(false);
});

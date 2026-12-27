import { expect, it } from "vitest";
import { claimsToHaveAsked, limited } from "../src/chat.ts";
import { hasOutside, outside, ownWords } from "../src/outside.ts";

it("knows a reply that waits for a yes it never asked for", () => {
  for (const text of [
    "Once you approve that step, I will reply with the number.",
    "I still need your approval to list them.",
  ]) {
    expect(claimsToHaveAsked(text, false)).toBe(true);
  }
  expect(claimsToHaveAsked("Once you approve of the plan, tell Sam.", false)).toBe(false);
});

it("takes a forwarded message inside the owner's for somebody else's words", () => {
  const text = `Look: ${outside("forwarded message", "join https://meet.google.com/abc-defg-hij")}`;
  expect(hasOutside(text)).toBe(true);
  expect(ownWords(text)).toBe("Look: ");
  expect(hasOutside("plain words")).toBe(false);
});

it("stops handing a reply more text than a model can hold", async () => {
  const tools = limited({
    specs: [],
    call: async () => ({ text: `<outside-0a>\n${"x".repeat(300_000)}\n</outside-0a>` }),
  });
  await tools.call("read", {});
  const second = await tools.call("read", {});
  expect(second.text.length).toBeLessThan(150_000);
  expect(second.text.match(/<\/?outside-/g)).toHaveLength(2);
  expect((await tools.call("read", {})).isError).toBe(true);
});

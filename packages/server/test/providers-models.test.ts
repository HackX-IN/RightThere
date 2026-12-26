import { expect, test } from "vitest";
import { GEMINI_NOT_CHAT } from "../src/providers.ts";

test("leaves out Gemini's models that cannot chat, and keeps the ones that can", () => {
  for (const id of [
    "gemini-3.1-flash-live-preview",
    "gemini-3.8-live",
    "gemini-3.5-live-translate-preview",
    "deep-research-preview-04-2026",
    "gemini-2.5-computer-use-preview",
    "antigravity-preview-latest",
  ]) {
    expect(GEMINI_NOT_CHAT.test(id), id).toBe(true);
  }
  for (const id of [
    "gemini-3.5-flash",
    "gemini-3.1-pro-preview",
    "gemini-4-argon",
    "gemma-4-31b",
  ]) {
    expect(GEMINI_NOT_CHAT.test(id), id).toBe(false);
  }
});

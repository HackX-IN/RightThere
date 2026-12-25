import { expect, it } from "vitest";
import { findInputError } from "../src/tool-source.ts";

it("does not run a pattern from a source, but checks everything else", () => {
  const schema = {
    type: "object",
    properties: { pattern: { type: "string", pattern: "^(a+)+$" }, count: { type: "integer" } },
    required: ["pattern"],
    additionalProperties: false,
  };
  const started = Date.now();
  expect(findInputError(schema, { pattern: `${"a".repeat(40)}!` })).toBeUndefined();
  expect(Date.now() - started).toBeLessThan(500);
  expect(findInputError(schema, {})).toContain("pattern");
  expect(findInputError(schema, { pattern: "a", count: "1" })).toContain("count");
  expect(findInputError(schema, { pattern: "a", other: 1 })).toBeDefined();
  const names = {
    type: "object",
    patternProperties: { "^(a+)+$": {} },
    additionalProperties: false,
  };
  expect(findInputError(names, { [`${"a".repeat(40)}!`]: 1 })).toBeUndefined();
});

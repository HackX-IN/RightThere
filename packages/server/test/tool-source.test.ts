import { expect, it } from "vitest";
import { findInputError, withObjects } from "../src/tool-source.ts";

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

const rule = {
  oneOf: [
    {
      type: "object",
      properties: { repeat: { const: "once" }, date: { type: "string" }, time: { type: "string" } },
      required: ["repeat", "date", "time"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: { repeat: { const: "hours" }, every: { type: "integer" } },
      required: ["repeat", "every"],
      additionalProperties: false,
    },
  ],
};
const add = {
  type: "object",
  properties: { title: { type: "string" }, rule },
  required: ["title", "rule"],
};

it("says which value or part is wrong in a choice of shapes", () => {
  const error = (value: unknown) => findInputError(add, { title: "Water", rule: value });
  expect(error({ repeat: "daily", time: "09:00" })).toBe(
    'rule.repeat: must be one of "once", "hours"',
  );
  const missing = error({ repeat: "once", time: "09:00" });
  expect(missing).toContain("rule.date");
  expect(missing).not.toContain("every");
});

it("opens an object that a small model sent as text, and only where no text fits", () => {
  const once = { repeat: "once", date: "2027-01-01", time: "09:00" };
  const opened = withObjects(add, { title: '{"a":1}', rule: JSON.stringify(once) });
  expect(opened).toEqual({ title: '{"a":1}', rule: once });
  expect(findInputError(add, opened)).toBeUndefined();
  for (const text of ["tomorrow", "null", "5", '"once"']) {
    expect(withObjects(add, { rule: text })).toEqual({ rule: text });
  }
  const loose = { properties: { any: {}, mixed: { anyOf: [{ type: "string" }, rule] } } };
  expect(withObjects(loose, { any: "{}", mixed: "{}" })).toEqual({ any: "{}", mixed: "{}" });
  // What was opened is checked like the rest.
  const bad = withObjects(add, { title: "Water", rule: '{"repeat":"once","extra":1}' });
  expect(findInputError(add, bad)).toBeDefined();
});

import { describe, expect, it } from "vitest";
import { fileBlock, ownParts } from "../src/chat/file-blocks.ts";
import { insertMention, mentionQuery } from "../src/chat/mentions.ts";
import { withAddresses } from "../src/chat/paste-links.ts";
import { axisTicks, parseChart } from "../src/lib/chart-data.ts";
import { parseCsv } from "../src/lib/csv.ts";
import { lazyPart } from "../src/lib/lazy-part.tsx";
import { needsSeparator, rosterTime, separatorTime } from "../src/lib/time.ts";

describe("mentions", () => {
  it.each([
    ["@", 1, ""],
    ["hi @mi", 6, "mi"],
    ["(@Zoë", 5, "Zoë"],
    ["me@example.com", 14, null],
    ["@mira done", 10, null],
  ])("reads %j", (draft, caret, text) => {
    expect(mentionQuery(draft, caret)?.text ?? null).toBe(text);
  });

  it("puts the name where the caret was and keeps the rest", () => {
    const query = mentionQuery("ask @mi about it", 7);
    expect(query && insertMention("ask @mi about it", query, "Mira")).toEqual({
      text: "ask @Mira about it",
      caret: 10,
    });
  });
});

describe("charts from a bot", () => {
  const chart = (over: object) =>
    JSON.stringify({
      type: "bar",
      labels: ["a", "b"],
      series: [{ name: "x", values: [1, 2] }],
      ...over,
    });

  it("reads a good one", () => {
    expect(parseChart(chart({}))?.series[0]?.values).toEqual([1, 2]);
  });

  it.each([
    ["not JSON", "bar chart"],
    ["null", "null"],
    ["an unknown type", chart({ type: "radar" })],
    ["a label that would throw when read", chart({ labels: [{ toString: 1 }, "b"] })],
    ["a missing value", chart({ series: [{ name: "x", values: [1] }] })],
    ["text as a value", chart({ series: [{ name: "x", values: [1, "2"] }] })],
    ["an empty series entry", chart({ series: [null] })],
    ["a negative slice", chart({ type: "pie", series: [{ name: "x", values: [1, -2] }] })],
    ["an empty pie", chart({ type: "pie", series: [{ name: "x", values: [0, 0] }] })],
  ])("refuses %s", (_, text) => {
    expect(parseChart(text)).toBeNull();
  });

  it.each([
    [
      [320, 540],
      [0, 200, 400, 600],
    ],
    [
      [-3, 4],
      [-4, -2, 0, 2, 4],
    ],
    [[0, 0], [0]],
    [
      [0.1, 0.3],
      [0, 0.1, 0.2, 0.3],
    ],
  ])("covers %j with round steps", (values, ticks) => {
    expect(axisTicks(values).slice(0, ticks.length)).toEqual(ticks);
  });
});

it("reads quoted CSV cells", () => {
  expect(parseCsv('a,b\r\n"x, ""y""","two\nlines"\n\n1,')).toEqual([
    ["a", "b"],
    ['x, "y"', "two\nlines"],
    ["1", ""],
  ]);
});

describe("times", () => {
  const now = new Date(2026, 11, 25, 9, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5).getTime();

  it("names today and yesterday by the calendar, not by 24 hours", () => {
    expect(rosterTime(at(24, 23), now)).toBe("Yesterday");
    expect(separatorTime(at(25, 0), now)).toMatch(/^Today /);
  });

  it("separates a new day and a long pause", () => {
    expect(needsSeparator(undefined, now)).toBe(true);
    expect(needsSeparator(at(24, 23), at(25, 0))).toBe(true);
    expect(needsSeparator(now - 60_000, now)).toBe(false);
  });
});

describe("files in a message", () => {
  it("come back as they were, even with code blocks inside", () => {
    const content = "a\n```js\nx\n```\nb";
    expect(ownParts(`Look at this\n${fileBlock("notes.md", content)}Thanks`)).toEqual([
      { text: "Look at this" },
      { file: "notes.md", content },
      { text: "Thanks" },
    ]);
  });

  it("leave ordinary messages alone", () => {
    expect(ownParts("one\n\ntwo")).toEqual([{ text: "one\n\ntwo" }]);
  });
});

describe("pasted links", () => {
  const link = { text: "the timetable", address: "https://example.com/a?b=1" };
  it("writes the address behind the words", () => {
    expect(withAddresses("See the\ntimetable now.", [link])).toBe(
      "See the\ntimetable (https://example.com/a?b=1) now.",
    );
  });
  it("tells links with the same words apart", () => {
    const links = ["https://a.example", "https://b.example"].map((address) => ({
      text: "here",
      address,
    }));
    expect(withAddresses("here and here", links)).toBe(
      "here (https://a.example) and here (https://b.example)",
    );
  });
  it("leaves a text alone that already shows the address", () => {
    const plain = "the timetable: https://example.com/a?b=1";
    expect(withAddresses(plain, [link])).toBe(plain);
    expect(
      withAddresses("https://a.example", [
        { text: "https://a.example", address: "https://a.example/" },
      ]),
    ).toBe("https://a.example");
  });
  it("skips words that the plain copy does not hold", () => {
    expect(withAddresses("Nothing (here)", [{ text: "a+(b", address: "https://a.example" }])).toBe(
      "Nothing (here)",
    );
  });
});

describe("parts that load later", () => {
  it("load once, and again after a failure", async () => {
    let tries = 0;
    const part = lazyPart(async () => {
      tries++;
      if (tries === 1) throw new Error("offline");
      return () => null;
    });
    await expect(part.load()).rejects.toThrow("offline");
    expect(part.loaded).toBeUndefined();
    await Promise.all([part.load(), part.load()]);
    expect(part.loaded).toBeTypeOf("function");
    expect(tries).toBe(2);
  });
});

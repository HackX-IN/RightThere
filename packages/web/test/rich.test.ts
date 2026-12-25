import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vitest";
import { ownParts, ownPieces } from "../src/chat/file-blocks.ts";
import { isWide, rehypeRich, settle, splitBlocks } from "../src/chat/rich.ts";
import { chartRows, parseChart } from "../src/lib/chart-data.ts";
import { parseCsv, toCsv } from "../src/lib/csv.ts";
import { highlight, languageName } from "../src/lib/highlight.ts";

const html = (text: string) =>
  renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      { remarkPlugins: [remarkGfm], rehypePlugins: [() => rehypeRich()] },
      text,
    ),
  );
const flat = (markup: string) => markup.replace(/\n+/g, "\n").trim();

const SAMPLES = [
  "# A\n\ntext\nmore\n\n- a\n\n- b\n\n  inside b\n\nafter",
  "1. a\n\n   ```js\n   x\n\n   y\n   ```\n\n2. b\n\n```py\n\n\n1\n```\nend",
  "- ```\n  a\n\n  b\n  ```\n- c",
  "> a\n\n> b\n\n    code\n\n    more\n\n***\n\n~~~\n```\n~~~\n\nx",
  "| a | b |\n| - | - |\n| 1 | 2 |\n\nSee [this][x].[^1]\n\n[^1]: Note\n\n[x]: https://example.com",
];

describe("a text in parts", () => {
  it.each(SAMPLES)("reads the same as in one piece: %j", (text) => {
    const parts = splitBlocks(text);
    expect(flat(parts.map((part) => html(part.text)).join("\n"))).toBe(flat(html(text)));
  });

  it("keeps the parts before the last one as they are while it grows", () => {
    const text = SAMPLES.slice(0, 2).join("\n\n");
    const all = splitBlocks(text).map((part) => part.text);
    for (let length = 1; length < text.length; length++) {
      const now = splitBlocks(settle(text.slice(0, length))).map((part) => part.text.trimEnd());
      const before = now.slice(0, -1);
      expect(all.slice(0, before.length).map((part) => part.trimEnd())).toEqual(before);
    }
  });

  it("knows code that is not finished", () => {
    expect(splitBlocks("a\n\n```chart\n{").at(-1)?.open).toBe(true);
    expect(splitBlocks("a\n\n```chart\n{}\n```").at(-1)?.open).toBe(false);
  });
});

describe("a reply that is still being written", () => {
  it.each([
    ["Costs:\n\n| a", "Costs:\n\n"],
    ["Costs:\n\n| a | b |\n| -", "Costs:\n\n"],
    ["| a | b |\n| - | - |\n| 1 | 2 |\n| 3", "| a | b |\n| - | - |\n| 1 | 2 |\n"],
    ["Points:\n-", "Points:\n"],
    ["Look\n\n``", "Look\n\n"],
    ["Look\n\n```py", "Look\n\n"],
    ["```py\nx\n``", "```py\nx\n"],
    ["> [!NO", ""],
    ["so **impor", "so **impor**"],
    ["so **", "so "],
    ["run `pnpm", "run `pnpm`"],
    ["see [the page](https://exa", "see the page"],
    ["![A](https://x.example/", ""],
    ["Plain words", "Plain words"],
  ])("shows %j as %j", (text, shown) => {
    expect(settle(text)).toBe(shown);
  });
});

describe("what our parts draw", () => {
  it("lines up numbers, and nothing else", () => {
    const markup = html(
      "| City | Price | Day |\n| - | - | - |\n| A | -5 % | Mon |\n| B | 1,200 € | 3 |",
    );
    expect(markup.match(/data-number/g)).toHaveLength(3);
    expect(markup).toContain('data-rows="2"');
  });

  it("knows callouts, and leaves other quotes alone", () => {
    expect(html("> [!warning]\n> Hot")).toMatch(/data-callout="warning">\s*<p>Hot/);
    expect(html("> [!NOPE]\n> Hot")).not.toContain("data-callout");
  });

  it("puts no picture inside a link", () => {
    const markup = html("[![Build](https://a.example/b.svg)](https://c.example/)");
    expect(markup).not.toContain("<a");
    expect(markup).toContain('src="https://c.example/"');
  });

  it("never lets HTML or other addresses through", () => {
    const markup = html(
      "<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) ![b](data:text/html,x)",
    );
    expect(markup).not.toMatch(/<img src=.?x|javascript:|data:text/);
  });

  it("gives room to code and tables only", () => {
    expect(isWide("a\n\n```\nx")).toBe(true);
    expect(isWide("| a |\n| - |")).toBe(true);
    expect(isWide("a - b\n\n---\n\n- c")).toBe(false);
  });
});

describe("coloured code", () => {
  const kinds = (source: string, language: string) =>
    highlight(source, language).filter(({ kind }) => kind !== "plain");

  it("finds the parts of a line", () => {
    expect(kinds('const a = load("x", 12); // it\'s', "ts")).toEqual([
      { kind: "keyword", text: "const" },
      { kind: "title", text: "load" },
      { kind: "string", text: '"x"' },
      { kind: "number", text: "12" },
      { kind: "comment", text: "// it's" },
    ]);
    expect(kinds('{"a": "b"}', "json").map(({ kind }) => kind)).toEqual(["attr", "string"]);
    expect(kinds("don't <b>", "html").map(({ text }) => text)).toEqual(["<b>"]);
  });

  const all =
    "js ts json python shell powershell html xml css sql yaml toml java kotlin csharp c go rust php ruby swift diff markdown constructor nothing";
  it.each(all.split(" "))("keeps every letter and stays quick: %s", (language) => {
    const hard = [
      "-",
      "a",
      '"',
      "'",
      "`",
      "/*",
      "<",
      "@",
      "$",
      " ",
      "\\",
      "1",
      "a-",
      '"a" ',
      "#",
      "\n",
    ];
    const start = performance.now();
    for (const text of hard) {
      const source = text.repeat(30_000 / text.length);
      expect(
        highlight(source, language)
          .map((token) => token.text)
          .join("") === source,
      ).toBe(true);
    }
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it("names languages", () => {
    expect(languageName("tsx")).toBe("TypeScript");
    expect(languageName("cpp")).toBe("C++");
    expect(languageName("")).toBe("Code");
    expect(languageName("constructor")).toBe("constructor");
  });
});

it("a saved table runs no formula", () => {
  const rows = [
    ["a", "=1+1", '@x "y"'],
    ["-5", "+3.5%", "-cmd|'x'!A"],
  ];
  expect(toCsv(rows)).toBe(`a,'=1+1,"'@x ""y"""\r\n-5,+3.5%,'-cmd|'x'!A`);
  expect(parseCsv(toCsv([["a,b", 'c"d']]))).toEqual([["a,b", 'c"d']]);
});

it("a chart can have a title, and gives its numbers back in rows", () => {
  const data = parseChart(
    '{"title":" T ","type":"bar","labels":["a"],"series":[{"name":"x","values":[1]}]}',
  );
  expect(data?.title).toBe("T");
  expect(data && chartRows(data)).toEqual([
    ["", "x"],
    ["a", "1"],
  ]);
});

describe("the owner's own words", () => {
  it("tells typed code from an added file", () => {
    expect(ownParts("Look at this:\n```\nx\n```")).toEqual([
      { text: "Look at this:" },
      { code: "x", language: "" },
    ]);
    expect(ownParts("```js\nx * y\n```\nok")).toEqual([
      { code: "x * y", language: "js" },
      { text: "ok" },
    ]);
  });

  it("does not take the end of typed code for a file", () => {
    expect(ownParts("```js\nx\n```\ntrip.csv\n```\na,b\n```\n")).toEqual([
      { code: "x", language: "js" },
      { file: "trip.csv", content: "a,b" },
    ]);
  });

  it("finds code and addresses, and changes nothing else", () => {
    expect(ownPieces("**a** `b` (https://c.example/d).")).toEqual([
      { text: "**a** " },
      { code: "b" },
      { text: " (" },
      { link: "https://c.example/d" },
      { text: ")." },
    ]);
  });
});

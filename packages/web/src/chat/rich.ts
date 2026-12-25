import type { ExtraProps } from "react-markdown";

type Element = NonNullable<ExtraProps["node"]>;
type Child = Element["children"][number];

const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
/** One inside a list stands further to the right. */
const INNER_FENCE = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)*(`{3,}(?=[^`]*$)|~{3,})/;
const ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
/** Notes and named links may be used anywhere in the text, so it has to stay in one piece. */
const DEFINITION = /^ {0,3}\[[^\]\n]+\]:/m;

export interface Block {
  text: string;
  /** Its code is not finished yet. */
  open: boolean;
}

/**
 * Cuts a Markdown text into parts that can be read on their own. While a reply is written only the
 * last one changes, so the parts before it need not be read and drawn again.
 */
export function splitBlocks(text: string): Block[] {
  const whole = DEFINITION.test(text);
  const blocks: Block[] = [];
  let lines: string[] = [];
  let fence = "";
  let blank = false;
  let list = false;
  const end = () => {
    if (lines.some((line) => line.trim())) {
      blocks.push({ text: lines.join("\n"), open: fence !== "" });
    }
    lines = [];
  };
  for (const line of text.split("\n")) {
    if (fence) {
      const [mark = ""] = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.slice(1) ?? [];
      if (mark.startsWith(fence)) fence = "";
    } else if (!line.trim()) {
      blank = true;
    } else {
      if (blank && !whole && !/^\s/.test(line) && !(list && ITEM.test(line))) end();
      if (!lines.some((before) => before.trim())) list = ITEM.test(line);
      blank = false;
      fence = (list ? INNER_FENCE : FENCE).exec(line)?.[1] ?? "";
    }
    lines.push(line);
  }
  end();
  return blocks;
}

/** Signs that may still turn into something else, such as `-` into a list or a line. */
const UNDECIDED = /^\s*(?:[-=*+#>_`~|:\s]+|\d{1,9}[.)]?|>\s?\[!?[A-Za-z]*\]?|[-*+]\s+\[[ xX]?\]?)$/;
const isDivider = (line: string) =>
  /^[ \t\r:|-]+$/.test(line) && line.includes("-") && line.includes("|");

/**
 * What can be shown of a reply that is still being written. The end of it waits until it is clear
 * what it will be, so that no sign flashes up and no row of a table grows letter by letter.
 */
export function settle(text: string): string {
  const block = splitBlocks(text).at(-1);
  if (!block) return "";
  const start = text.lastIndexOf("\n") + 1;
  const line = text.slice(start);
  const before = text.slice(0, start);
  if (block.open) {
    if (/^\s*[`~]+$/.test(line)) return before;
    // The line that opens the code may still get the name of its language.
    return block.text.includes("\n") ? text : before;
  }
  if (line && UNDECIDED.test(line)) return settle(before);
  if (block.text.trimStart().startsWith("|")) {
    const rows = block.text.trim().split("\n");
    const whole = text.endsWith("\n") ? rows : rows.slice(0, -1);
    if (whole.length < 2) return text.slice(0, text.lastIndexOf(block.text));
    if (line.startsWith("|") && isDivider(whole[1] ?? "")) return before;
    return text;
  }
  return before + closeMarks(line);
}

/** Ends what is open in the last line, or leaves its sign out while there is nothing in it. */
function closeMarks(line: string): string {
  let rest = line;
  if ((rest.match(/`/g)?.length ?? 0) % 2 === 1) {
    return rest.endsWith("`") ? rest.slice(0, -1) : `${rest}\``;
  }
  rest = rest
    .replace(/!\[[^\]\n]*(?:\](?:\([^)\n]*)?)?$/, "")
    .replace(/\[([^\]\n]*)\]\([^)\n]*$/, "$1")
    .replace(/\[(?!\^)([^\]\n]*)$/, "$1")
    .replace(/\[\^[^\]\n]*$/, "");
  for (const mark of ["**", "~~"]) {
    if (rest.split(mark).length % 2 === 1) continue;
    const words = rest.slice(rest.lastIndexOf(mark) + 2);
    rest = words.trim() ? `${rest.trimEnd()}${mark}` : rest.slice(0, rest.lastIndexOf(mark));
  }
  return rest;
}

/** Something in it needs more room than words do. */
export const isWide = (text: string) =>
  text.split("\n").some((line) => INNER_FENCE.test(line) || isDivider(line));

export const textOf = (node: Child | Element): string =>
  node.type === "text" ? node.value : "children" in node ? node.children.map(textOf).join("") : "";

const isElement = (node: Child, ...names: string[]): node is Element =>
  node.type === "element" && names.includes(node.tagName);

const NUMBER = /^[-+−(]?\s?[\p{Sc}]?\s?[-+−]?\d[\d.,'’\s]*\s?(?:[%‰\p{Sc}]|[A-Za-zµ°]{1,3})?\)?$/u;

export const CALLOUTS = ["note", "tip", "important", "warning", "caution"] as const;
export type Callout = (typeof CALLOUTS)[number];

/** Marks what our own parts draw: columns of numbers, callouts, pictures in links and notes. */
export function rehypeRich() {
  const visit = (node: { children: Child[] }) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.tagName === "table") markNumbers(child);
      else if (child.tagName === "blockquote") markCallout(child);
      else if (child.tagName === "a") markLink(child);
      // Every message has notes of its own, so this name would stand on the page more than once.
      if (child.properties.id === "footnote-label") delete child.properties.id;
      visit(child);
    }
  };
  return visit;
}

function rowsOf(table: Element): Element[][] {
  return table.children
    .filter((part) => isElement(part, "thead", "tbody"))
    .flatMap(({ children }) => children.filter((row) => isElement(row, "tr")))
    .map(({ children }) => children.filter((cell) => isElement(cell, "th", "td")));
}

function markNumbers(table: Element): void {
  const [head = [], ...body] = rowsOf(table);
  table.properties.dataRows = body.length;
  for (const [column, cell] of head.entries()) {
    const values = body.map((row) => (row[column] ? textOf(row[column]).trim() : ""));
    const filled = values.filter((value) => value && !/^[-–—]$/.test(value));
    if (filled.length === 0 || !filled.every((value) => NUMBER.test(value))) continue;
    for (const target of [cell, ...body.flatMap((row) => row[column] ?? [])]) {
      target.properties.dataNumber = "";
    }
  }
}

function markCallout(quote: Element): void {
  const first = quote.children.find((child) => isElement(child, "p"));
  const start = first?.children[0];
  if (!first || start?.type !== "text") return;
  const [mark = "", name = ""] = /^\[!([A-Za-z]+)\][ \t]*(?:\n|$)/.exec(start.value) ?? [];
  const kind = CALLOUTS.find((callout) => callout === name.toLowerCase());
  if (!kind) return;
  quote.properties.dataCallout = kind;
  start.value = start.value.slice(mark.length);
  if (!textOf(first).trim()) quote.children.splice(quote.children.indexOf(first), 1);
}

function markLink(link: Element): void {
  delete link.properties.ariaDescribedBy;
  const picture = link.children.find((child) => isElement(child, "img"));
  // Nothing that can be pressed may stand inside a link, so the picture's card opens the link.
  if (!picture) return;
  link.tagName = "span";
  picture.properties.src = link.properties.href ?? "";
  link.properties = {};
}

import { visible, visibleText } from "./visible.ts";

/**
 * Marks as Telegram entities: they are places in the text, so nothing a bot or a tool wrote is ever
 * read as markup and nothing needs escaping. Places count in UTF-16 units, as string lengths do.
 */
export interface Entity {
  type: "bold" | "code" | "pre" | "expandable_blockquote";
  offset: number;
  length: number;
  language?: string;
}

export interface Formatted {
  text: string;
  entities: Entity[];
}

const MAX_PLAIN = 500;

/** The marks that are left when the text is cut to `end`. */
export const clip = (entities: Entity[], end: number): Entity[] =>
  entities
    .filter(({ offset }) => offset < end)
    .map((one) => ({ ...one, length: Math.min(one.length, end - one.offset) }));

/** A block of code, a table, a heading, bold or inline code. Links stay as they are written. */
const MARKS =
  /```([\w+-]*)\n([\s\S]*?)\n?```|((?:^\|.*\|[ \t]*(?:\n|$)){2,})|^#{1,6} +(.+)$|\*\*(.+?)\*\*|`([^`\n]+)`/gm;

/** Telegram shows signs like ** as they are, so they become what they mean. */
export function formatReply(markdown: string): Formatted {
  let text = "";
  const entities: Entity[] = [];
  let from = 0;
  const add = (type: Entity["type"], part: string, language?: string) => {
    if (!part) return;
    entities.push({
      type,
      offset: text.length,
      length: part.length,
      ...(language && { language }),
    });
    text += part;
  };
  for (const match of markdown.matchAll(MARKS)) {
    const [whole, language, code, table, heading, bold, inline] = match;
    text += markdown.slice(from, match.index);
    from = match.index + whole.length;
    if (code !== undefined) add("pre", code, language);
    else if (table !== undefined) {
      add("pre", table.trimEnd());
      if (table.endsWith("\n")) text += "\n";
    } else if (inline !== undefined) add("code", inline);
    else add("bold", (heading ?? bold ?? "").replaceAll("**", ""));
  }
  return { text: text + markdown.slice(from), entities };
}

/** A following line of a long value starts with a bar, so that it cannot pass for another field. */
const value = (text: string, indent: string) =>
  text === "" ? '""' : text.replaceAll("\n", `\n${indent}│ `);

const key = (name: string) => (/^[\w.-]+$/.test(name) ? name : JSON.stringify(name));

const bare = (input: unknown) =>
  typeof input !== "object" || input === null || Object.keys(input).length === 0;

/** Every name and value of the arguments, without the brackets and quotes of JSON. */
function lines(input: object, indent: string): string[] {
  return Object.entries(input).flatMap(([name, inner]) => {
    const label = `${indent}${Array.isArray(input) ? "•" : `${key(name)}:`}`;
    if (bare(inner)) {
      const shown = typeof inner === "string" ? value(inner, indent) : JSON.stringify(inner);
      return [`${label} ${shown}`];
    }
    return [label, ...lines(inner as object, `${indent}   `)];
  });
}

/** `COMPOSIO_SEARCH_TOOLS` of composio reads "Composio · search tools". */
function title(source: string, tool: string): string {
  const words = visibleText(tool.replaceAll("_", " "));
  const lower = words === words.toUpperCase() ? words.toLowerCase() : words;
  const own = `${source.toLowerCase()} `;
  const short = lower.toLowerCase().startsWith(own) ? lower.slice(own.length) : lower;
  return `${source.replace(/^./, (letter) => letter.toUpperCase())} · ${short}`;
}

/**
 * The model's plain words come first, and every argument follows, folded away until tapped. The words
 * can be wrong, so they never replace the arguments.
 */
export function formatApproval(
  action: { source: string; tool: string; input: Record<string, unknown> },
  explained = "",
): Formatted {
  const ask = "May I do this?";
  const what = title(action.source, action.tool);
  const plain = visibleText(explained).trim().slice(0, MAX_PLAIN);
  const details = lines(visible(action.input), "").join("\n");
  const head = [ask, "", what, ...(plain ? ["", plain] : [])].join("\n");
  const entities: Entity[] = [
    { type: "bold", offset: 0, length: ask.length },
    { type: "bold", offset: ask.length + 2, length: what.length },
  ];
  if (!details) return { text: head, entities };
  entities.push({ type: "expandable_blockquote", offset: head.length + 2, length: details.length });
  return { text: `${head}\n\n${details}`, entities };
}

/** Cuts a formatted text into messages, each with the marks that fall inside it. */
export function splitFormatted(
  { text, entities }: Formatted,
  split: (text: string) => string[],
): Formatted[] {
  let from = 0;
  return split(text).map((part) => {
    const at = text.indexOf(part, from);
    from = at + part.length;
    const marks = entities.flatMap((entity) => {
      const start = Math.max(entity.offset, at);
      const end = Math.min(entity.offset + entity.length, from);
      return end > start ? [{ ...entity, offset: start - at, length: end - start }] : [];
    });
    return { text: part, entities: marks };
  });
}

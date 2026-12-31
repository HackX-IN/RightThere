import { COMPOSIO_APPS, composioActions } from "@rightthere/server/app-catalog";
import { actionLine } from "@rightthere/server/plain-words";

/** Turns what bots write into the few plain words that fit in a notification. */

/** Characters that could hide or reorder words, so that an action always reads as it is. */
const HIDDEN = /[\p{Cc}\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]+/gu;

/** One line of plain text, cut at a word. */
export function short(text: string, max: number): string {
  const line = text.replace(HIDDEN, " ").replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut
    .slice(0, space > max / 2 ? space : undefined)
    .replace(/[\s,;:.–-]+$/, "")
    .replace(/[\ud800-\udbff]$/, "")}…`;
}

const inline = (text: string) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=$|[\s).,;:!?])/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+.!|-])/g, "$1");

const LIST = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;

/** The words of a Markdown text without its headings, tables and code. */
export function plainLines(markdown: string): string[] {
  const text = markdown.replace(
    /^\s*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\s*\1[^\n]*$|$(?![\s\S]))/gm,
    "",
  );
  const lines: string[] = [];
  const headings: string[] = [];
  let paragraph = "";
  const end = () => {
    if (paragraph) lines.push(paragraph);
    paragraph = "";
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:>\s?)+/, "").trim();
    if (!line || /^([-*_]\s*){3,}$/.test(line) || line.startsWith("|")) end();
    else if (/^#{1,6}\s/.test(line)) {
      end();
      headings.push(inline(line.replace(/^#+\s+|\s+#+$/g, "")));
    } else if (LIST.test(line)) {
      end();
      paragraph = inline(line.replace(LIST, ""));
    } else paragraph = `${paragraph} ${inline(line)}`.trim();
  }
  end();
  return lines.length > 0 ? lines : headings;
}

/** A polite start that says nothing yet. */
const OPENER =
  /^(sure|of course|certainly|absolutely|great|okay|ok|got it|no problem|happy to|here (is|are|you go)|here['’]s|let me)\b/i;

/** The first sentences that say something. */
export function gist(markdown: string, max = 160): string {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const sentences = plainLines(markdown).flatMap((line) =>
    [...segmenter.segment(/[\p{L}\p{N}]$/u.test(line) ? `${line}.` : line)]
      .map(({ segment }) => segment.trim())
      .filter(Boolean),
  );
  while (
    sentences.length > 1 &&
    sentences[0] &&
    sentences[0].length < 50 &&
    OPENER.test(sentences[0])
  )
    sentences.shift();
  let text = "";
  for (const sentence of sentences) {
    if (text && (text.length > max / 2 || text.length + sentence.length >= max)) break;
    text = `${text} ${sentence}`.trim();
  }
  return short(text, max);
}

const TASKS =
  /^\W*(action items?|action points?|actions|to-?dos?|tasks|next steps|follow-?ups?)\b[^\p{L}]*$/iu;

const isHeading = (line: string) =>
  /^\s*#{1,6}\s/.test(line) || /^\s*(\*\*|__).+(\*\*|__):?\s*$/.test(line);
const startsTasks = (line: string) => isHeading(line) && TASKS.test(line.replace(/[#*_]/g, ""));

/** What meeting notes say before their list of things to do. */
export function beforeTasks(notes: string): string {
  const lines = notes.split(/\r?\n/);
  const at = lines.findIndex(startsTasks);
  return (at < 0 ? lines : lines.slice(0, at)).join("\n");
}

/** How many things there are to do according to meeting notes. Undefined when they do not say. */
export function actionItems(notes: string): number | undefined {
  let count: number | undefined;
  let rows = 0;
  for (const line of notes.split(/\r?\n/)) {
    if (isHeading(line)) {
      if (count !== undefined) break;
      if (startsTasks(line)) count = 0;
    } else if (count !== undefined) {
      if (/^\s?([-*+]|\d+[.)])\s/.test(line) && !/^\W*(none|no )/i.test(line.replace(LIST, "")))
        count++;
      else if (/^\s*\|/.test(line)) rows++;
    }
  }
  // A table has two lines that are not tasks: its titles and the line below them.
  if (count === 0 && rows > 2) return rows - 2;
  return count;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** Our own tools have names that only make sense next to the name of their source. */
const OWN: Record<string, string> = {
  "browser.open": "open a web page",
  "browser.click": "click something on a web page",
  "browser.fill": "fill in a form on a web page",
  "schedules.add": "set up a scheduled task",
  "schedules.remove": "remove a scheduled task",
  "meetings.join": "join a meeting",
  "code.run": "run some code",
  "apps.windows": "see which programs are open",
  "apps.read": "read a program's window",
  "apps.open": "open a program",
  "apps.click": "press something in a program",
  "apps.fill": "type into a program",
  "apps.point": "show you where something is",
  "screen.use_window": "see and use a window",
  "screen.left_click": "click something in a window",
  "screen.double_click": "click something in a window",
  "screen.right_click": "click something in a window",
  "screen.left_click_drag": "drag something in a window",
  "screen.type": "type into a window",
  "screen.key": "press a key in a window",
};
const VERBS =
  /^(add|archive|book|buy|cancel|create|delete|edit|make|move|open|order|post|publish|remove|send|share|start|update|write)$/;
const NO_ARTICLE = /s$|^(access|code|data|feedback|mail|money|text)$/;

/** "send_email" becomes "send an email". */
/** The first words of what a step is about, such as a search or an address. */
export function stepDetail(step: {
  source: string;
  tool: string;
  input: Record<string, unknown>;
  result: string;
}): string {
  const { source, tool, input, result } = step;
  // The bot names a link by its mark on the page, which says nothing to a person.
  const [, address] = (source === "browser" && /^Address: (\S+)/.exec(result)) || [];
  if (address) return address.replace(/^https?:\/\/(www\.)?/, "");
  if ("ref" in input) return "";
  // Filters in words: a wrong date or name in a search is seen here, since no card asks about it.
  const several = source !== "composio" && Object.keys(input).length > 1;
  if (several || composioActions(tool, input)) {
    return actionLine(source, tool, input).replace(/^[^:]*: /, "");
  }
  if (source === "composio") return "";
  const text = Object.values(input).find((value) => typeof value === "string" && value.trim());
  return typeof text === "string" ? (text.trim().split("\n")[0] ?? "") : "";
}

/** What Composio is asked to run, in words, instead of the name of the tool that runs it. */
export function composioWords(tool: string, input: Record<string, unknown>): string | undefined {
  const actions = composioActions(tool, input);
  if (!actions) return /multi_execute/i.test(tool) ? "use a connected app" : undefined;
  const names = actions.map(
    ({ app }) => COMPOSIO_APPS.find(({ slug }) => slug === app)?.name ?? app,
  );
  const where = [...new Set(names)].join(" and ");
  if (actions.every(({ reads }) => reads)) return `look at ${where}`;
  const [only, ...more] = actions;
  if (only && more.length === 0) return `${only.name.replaceAll("_", " ")} in ${where}`;
  return `do ${actions.length} things in ${where}`;
}

export function actionWords(
  source: string,
  tool: string,
  input: Record<string, unknown> = {},
): string {
  const composio = composioWords(tool, input);
  if (composio) return short(composio, 60);
  const own = OWN[`${source}.${tool}`];
  if (own) return own;
  const words = tool
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_.\-/]+/g, " ")
    .toLowerCase()
    .trim()
    .split(/\s+/);
  const [verb = "", thing = ""] = words;
  if (words.length === 2 && VERBS.test(verb) && !NO_ARTICLE.test(thing)) {
    return short(`${verb} ${/^[aeiou]/.test(thing) ? "an" : "a"} ${thing}`, 60);
  }
  return short(words.join(" "), 60);
}

const WHO = ["to", "recipient", "recipients", "email", "attendees", "channel", "chat"];
const WHAT = ["subject", "title", "name", "summary", "amount", "price", "path", "file", "query"];

const said = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.length > 2
      ? `${value.slice(0, 2).join(", ")} and ${value.length - 2} more`
      : value.join(", ");
  }
  return "";
};

/** Whom or what an action is about. The chat shows all of it, this is only what tells it apart. */
export function actionTarget(input: Record<string, unknown>): string {
  const names = new Map(Object.keys(input).map((name) => [name.toLowerCase(), said(input[name])]));
  const find = (wanted: string[]) => wanted.find((name) => names.get(name)?.trim());
  const parts: string[] = [];
  const who = find(WHO);
  if (who) parts.push(`To ${short(names.get(who) ?? "", 70)}`);
  const what = find(WHAT);
  if (what) parts.push(`“${short(names.get(what) ?? "", 70)}”`);
  const url = names.get("url") ?? names.get("link");
  if (url) parts.push(short(url.replace(/^https?:\/\/(www\.)?/, ""), 80));
  if (parts.length > 0) return parts.join(" · ");
  const rest = [...names].filter(([, value]) => value.trim()).slice(0, 2);
  return rest
    .map(([name, value]) => `${short(name.replace(/[_-]+/g, " "), 30)}: ${short(value, 70)}`)
    .join(" · ");
}

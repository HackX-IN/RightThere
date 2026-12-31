import { composioActions } from "./app-catalog.ts";
import type { OwnerRule } from "./owner-rules.ts";

/** What a tool will really be asked, in a line the owner can check. Made from the arguments by code. */

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const DAY =
  /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/;
const MAX_VALUE = 80;
const MAX_LINE = 400;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu;

const BEFORE: Record<string, string> = {
  ...{ from: "from", sender: "from", to: "to", cc: "copy to", bcc: "hidden copy to" },
  ...{ recipient: "to", recipients: "to", attendees: "with", in: "in", label: "labelled" },
  ...{ after: "after", since: "since", start: "from", start_date: "from", time_min: "from" },
  ...{ newer: "after", older: "before", newer_than: "from the last", older_than: "older than" },
  ...{ before: "before", until: "until", end: "until", end_date: "until", time_max: "until" },
  ...{ subject: "subject", filename: "file", has: "has", is: "", limit: "at most" },
  ...{ max_results: "at most", page_size: "at most", per_page: "at most", timezone: "times in" },
};
const FREE = new Set(["query", "q", "search", "text", "words", "keywords", "search_query"]);

/** 2026-12-01 and 2026/12/01 become 1 Dec 2026. The time stays as it was written. */
export function day(value: string): string | undefined {
  const [, year, month, date, time, zone] = DAY.exec(value) ?? [];
  const name = MONTHS[Number(month) - 1];
  if (!name) return;
  const at = time ? ` ${time}${zone === "Z" ? " UTC" : zone ? ` UTC${zone}` : ""}` : "";
  return `${Number(date)} ${name} ${year}${at}`;
}

function shown(value: unknown): string {
  if (Array.isArray(value)) return value.map(shown).join(", ");
  if (typeof value === "object" && value !== null) {
    return Object.entries(value)
      .map(([key, inner]) => `${key.replaceAll("_", " ")} ${shown(inner)}`)
      .join(", ");
  }
  const text = String(value).replace(HIDDEN, " ").trim();
  const cut = text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
  return day(text) ?? cut;
}

/** Gmail and others take their filters inside the text: `from:ana after:2026/12/01 has:attachment`. */
function searched(query: string): string[] {
  const parts: string[] = [];
  const rest = query.replace(
    /(^|\s)(-?)([a-z_]+):(?:"([^"]*)"|\(([^)]*)\)|(\S+))/gi,
    (whole, _space, not, key, quoted, group, plain) => {
      const word = Object.hasOwn(BEFORE, key.toLowerCase()) ? BEFORE[key.toLowerCase()] : undefined;
      if (word === undefined) return whole;
      parts.push([not && "not", word, shown(quoted ?? group ?? plain)].filter(Boolean).join(" "));
      return " ";
    },
  );
  const words = shown(rest);
  return words ? [`“${words}”`, ...parts] : parts;
}

function argument(name: string, value: unknown): string[] {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value) && value.length === 0) return [];
  const key = name
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replaceAll("-", "_");
  const words = key.replaceAll("_", " ");
  if (typeof value === "boolean") return [value ? words : `not ${words}`];
  if (FREE.has(key) && typeof value === "string") return searched(value);
  return [
    Object.hasOwn(BEFORE, key) ? `${BEFORE[key]} ${shown(value)}` : `${words}: ${shown(value)}`,
  ];
}

const capital = (text: string) => text.replace(/^\p{L}/u, (letter) => letter.toUpperCase());

/** "Search Gmail: from Priya, after 1 Dec 2026, has attachment". */
export function actionLine(source: string, tool: string, input: Record<string, unknown>): string {
  const actions = composioActions(tool, input);
  const lines = actions
    ? actions.map((action) => one(action.app, action.name, action.input))
    : [one(source, tool, input)];
  const line = lines.join("; ");
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
}

function one(source: string, tool: string, input: Record<string, unknown>): string {
  let name = tool.toLowerCase().replaceAll("-", "_");
  const app = `${source.toLowerCase().replaceAll("-", "_")}_`;
  while (name.startsWith(app)) name = name.slice(app.length);
  const [verb = "", ...thing] = name.split("_").filter(Boolean);
  const place = capital(source.replaceAll("_", " "));
  const start = [capital(verb), ...thing, verb && "in", place].filter(Boolean).join(" ");
  const details = Object.entries(input).flatMap(([key, value]) => argument(key, value));
  return details.length > 0 ? `${start}: ${details.join(", ")}` : start;
}

const KINDS = {
  ...{ look: "looking something up", send: "sending", delete: "deleting", buy: "paying or buying" },
  ...{ publish: "publishing or sharing", change: "changing anything" },
};

const list = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : (words[0] ?? "");

/** A saved rule as RightThere will apply it, so that the owner sees what their sentence became. */
export function ruleLine({ limit, does, words, apps, over }: OwnerRule): string {
  const what = does.length > 0 ? list(does.map((kind) => KINDS[kind])) : "anything";
  const parts = [
    limit === "never" ? `Never allow ${what}` : `Always ask before ${what}`,
    apps.length > 0 && `in ${list(apps)}`,
    words.length > 0 && `that mentions ${list(words.map((word) => `“${word}”`))}`,
    over !== undefined && `over ${over.toLocaleString("en")}`,
  ];
  return parts.filter(Boolean).join(" ");
}

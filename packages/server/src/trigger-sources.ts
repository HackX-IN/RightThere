import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import type { Look } from "./app-catalog.ts";
import { extract } from "./extract.ts";
import { BlockedAddressError, guardedFetch } from "./guarded-fetch.ts";
import { ToolboxError } from "./toolbox.ts";

/** Something that a trigger found. Everything in it comes from outside. */
export interface Found {
  /** Stays the same for as long as it is the same thing. */
  id: string;
  /** What the bot is shown. */
  shown: Record<string, string>;
}

const DAY_MS = 86_400_000;
const MAX_TEXT_CHARS = 600;
const PAGE_BYTES = 2 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 30_000;
const MAX_PAGE_CHARS = 12_000;
const MAX_ENTRIES = 100;
const MAX_FILES = 2_000;
const MAX_READ_BYTES = 5 * 1024 * 1024;
const MAX_FILE_CHARS = 4_000;
/** A file that is younger may still be on its way. */
const SETTLED_MS = 10_000;
/** What browsers and Office leave next to a file that is not finished or is open. */
const UNFINISHED = /^[.~]|\.(crdownload|part|partial|tmp|download)$/i;

const word = (value: unknown, most = 300): string =>
  typeof value === "string" ? value.slice(0, most) : typeof value === "number" ? String(value) : "";
const inside = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** What each app is asked. The names of the actions stand in `APP_LOOKS`, which only read. */
export const LOOK_NAMES: Record<Look, string> = {
  email: "Gmail",
  calendar: "Google Calendar",
  slack: "Slack",
  github: "GitHub",
};

/** `wide` looks further, for something to try a trigger with. */
export function lookInput(
  kind: Look,
  query: string,
  now = Date.now(),
  wide = false,
): Record<string, unknown> {
  const day = new Date(now - (wide ? 365 : 2) * DAY_MS).toISOString().slice(0, 10);
  switch (kind) {
    case "email":
      return {
        query: `in:inbox newer_than:${wide ? 30 : 2}d ${query}`.trim(),
        max_results: 20,
        verbose: false,
        include_payload: false,
      };
    case "calendar":
      return {
        calendarId: "primary",
        timeMin: new Date(now).toISOString(),
        timeMax: new Date(now + minutes(query, wide) * 60_000).toISOString(),
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 20,
      };
    case "slack":
      return { query, sort: "timestamp", sort_dir: "desc", count: 20 };
    case "github":
      return { q: `${query} created:>=${day}`, sort: "created", order: "desc", per_page: 20 };
  }
}

const minutes = (query: string, wide: boolean) => (wide ? 14 * 24 * 60 : Number(query));

const READERS: Record<
  Look,
  (
    fields: Record<string, unknown>,
    now: number,
    query: string,
    wide: boolean,
  ) => Found | null | undefined
> = {
  email: (fields) => {
    const id = word(fields.messageId) || word(fields.message_id);
    if (!id) return undefined;
    const preview = inside(fields.preview);
    return {
      id,
      shown: {
        id,
        from: word(fields.sender) || word(fields.from),
        subject: word(fields.subject) || word(preview.subject),
        at: word(fields.messageTimestamp),
        preview:
          word(preview.body, MAX_TEXT_CHARS) ||
          word(fields.snippet, MAX_TEXT_CHARS) ||
          word(fields.messageText, MAX_TEXT_CHARS),
      },
    };
  },
  calendar: (fields, now, query, wide) => {
    const at = word(inside(fields.start).dateTime);
    const id = word(fields.id);
    // An event for a whole day has a date and no time, and does not start soon.
    if (!id || !at) return undefined;
    const starts = Date.parse(at);
    // Google also gives what has already begun.
    if (!(starts > now && starts <= now + minutes(query, wide) * 60_000)) return null;
    if (word(fields.status) === "cancelled") return null;
    const people = Array.isArray(fields.attendees) ? fields.attendees : [];
    return {
      // Moved to another time, it is announced again.
      id: `${id} ${at}`,
      shown: {
        title: word(fields.summary),
        starts: at,
        ends: word(inside(fields.end).dateTime),
        where: word(fields.location) || word(fields.hangoutLink),
        people: people
          .slice(0, 20)
          .map((one) => word(inside(one).email, 120))
          .filter(Boolean)
          .join(", "),
        about: word(fields.description, MAX_TEXT_CHARS),
      },
    };
  },
  slack: (fields, now, _query, wide) => {
    const ts = word(fields.ts);
    const text = word(fields.text, MAX_TEXT_CHARS);
    if (!/^\d+\.\d+$/.test(ts) || !text) return undefined;
    // An old message moves up into the list when a newer one is deleted.
    if (!wide && Number(ts) * 1000 < now - 2 * DAY_MS) return null;
    const channel = inside(fields.channel);
    return {
      id: `${word(channel.id) || word(fields.channel)} ${ts}`,
      shown: {
        from: word(fields.username) || word(fields.user),
        channel: word(channel.name) || word(fields.channel),
        text,
        link: word(fields.permalink),
      },
    };
  },
  github: (fields) => {
    const link = word(fields.html_url) || word(fields.url);
    const title = word(fields.title);
    if (!/\/(issues|pull|pulls)\/\d+$/.test(link) || !title) return undefined;
    return {
      id: link,
      shown: {
        title,
        from: word(inside(fields.user).login),
        kind: fields.pull_request || /\/pulls?\//.test(link) ? "pull request" : "issue",
        link,
        text: word(fields.body, MAX_TEXT_CHARS),
      },
    };
  },
};

/**
 * Reads what Composio answered. Its exact shape is not published, so it is searched rather than
 * expected: each kind knows its things by the fields that only they have.
 */
export function readLook(
  kind: Look,
  text: string,
  query = "",
  now = Date.now(),
  wide = false,
): Found[] {
  const found = new Map<string, Found>();
  const walk = (node: unknown, depth: number): void => {
    if (depth > 12 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const one of node) walk(one, depth + 1);
      return;
    }
    const fields = node as Record<string, unknown>;
    if (fields.successful === false) {
      throw new ToolboxError(word(fields.error) || `${LOOK_NAMES[kind]} failed.`);
    }
    const one = READERS[kind](fields, now, query, wide);
    if (one) found.set(one.id, one);
    // Null is one of its things too, only not one to tell about.
    if (one !== undefined) return;
    for (const value of Object.values(fields)) walk(value, depth + 1);
  };
  let answer: unknown;
  try {
    answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new ToolboxError(`${LOOK_NAMES[kind]} gave an answer that could not be read.`);
  }
  walk(answer, 0);
  return [...found.values()];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/**
 * The words of a page. The patterns never look past the next bracket, so that a page made to be
 * slow to read is not.
 */
function plain(html: string): string {
  let rest = html;
  for (const name of ["script", "style", "noscript", "svg"]) rest = without(rest, name);
  return rest
    .replace(/<[^<>]*>/g, " ")
    .replace(/&(?:#(\d{1,7})|([a-z]{2,6}));/g, (all, code, name) =>
      code ? character(Number(code)) : (ENTITIES[name] ?? (name === "nbsp" ? " " : all)),
    )
    .replace(/\s+/g, " ")
    .trim();
}
const character = (code: number) =>
  code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";

function without(html: string, name: string): string {
  const lower = html.toLowerCase();
  const kept: string[] = [];
  let at = 0;
  for (;;) {
    const start = lower.indexOf(`<${name}`, at);
    if (start < 0) return kept.join(" ") + html.slice(at);
    kept.push(html.slice(at, start));
    const end = lower.indexOf(`</${name}`, start);
    if (end < 0) return kept.join(" ");
    at = end;
  }
}

/** The parts between `<name …>` and `</name>`, in order. */
function parts(xml: string, name: string, most: number): string[] {
  const list: string[] = [];
  let at = 0;
  while (list.length < most) {
    const start = xml.indexOf(`<${name}`, at);
    if (start < 0) break;
    const open = xml.indexOf(">", start);
    const end = open < 0 ? -1 : xml.indexOf(`</${name}>`, open);
    if (end < 0) break;
    // `<item` also begins `<items>`.
    if (/[\s>]/.test(xml[start + name.length + 1] ?? "")) list.push(xml.slice(open + 1, end));
    at = end;
  }
  return list;
}

const inner = (xml: string, name: string, most = 300) =>
  plain(
    (parts(xml, name, 1)[0] ?? "")
      .replaceAll("<![CDATA[", "")
      .replaceAll("]]>", "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">"),
  ).slice(0, most);

/** The entries of an RSS or Atom feed, or nothing when it is an ordinary page. */
export function readFeed(text: string): Found[] | undefined {
  if (!/<(rss|feed|rdf:RDF)[\s>]/.test(text.slice(0, 2_000))) return undefined;
  return [...parts(text, "item", MAX_ENTRIES), ...parts(text, "entry", MAX_ENTRIES)]
    .slice(0, MAX_ENTRIES)
    .flatMap((entry) => {
      const title = inner(entry, "title");
      const link = inner(entry, "link") || /<link[^<>]*\shref="([^"<>]{1,500})"/.exec(entry)?.[1];
      const id = inner(entry, "guid") || inner(entry, "id") || link || title;
      if (!id) return [];
      const about =
        inner(entry, "description", MAX_TEXT_CHARS) ||
        inner(entry, "summary", MAX_TEXT_CHARS) ||
        inner(entry, "content", MAX_TEXT_CHARS);
      return [{ id, shown: { title, link: link ?? "", about } }];
    });
}

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** New entries of a feed, or a page whose words are other than before. Only on the public internet. */
export async function lookAtPage(
  address: string,
  signal: AbortSignal,
  fetch: Fetch = guardedFetch({ maxBytes: PAGE_BYTES, timeoutMs: PAGE_TIMEOUT_MS }),
): Promise<Found[]> {
  let text: string;
  try {
    const answer = await fetch(address, {
      signal,
      headers: { accept: "application/rss+xml, application/atom+xml, text/html, text/plain" },
    });
    if (!answer.ok) {
      await answer.body?.cancel();
      throw new ToolboxError(`The page answered with ${answer.status}.`);
    }
    if (!/text|xml|json/i.test(answer.headers.get("content-type") ?? "text/html")) {
      await answer.body?.cancel();
      throw new ToolboxError("This address is a file, not a page or a feed.");
    }
    text = await answer.text();
  } catch (error) {
    if (error instanceof ToolboxError) throw error;
    // Undici wraps what went wrong while connecting.
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    throw new ToolboxError(
      cause instanceof BlockedAddressError ? cause.message : "The page could not be opened.",
    );
  }
  const feed = readFeed(text);
  if (feed) return feed;
  const words = plain(text);
  if (!words) throw new ToolboxError("The page has no text without its scripts.");
  return [
    {
      id: createHash("sha256").update(words).digest("hex"),
      shown: { page: address, text: words.slice(0, MAX_PAGE_CHARS) },
    },
  ];
}

/** The real folder, if it is one that may be watched. */
export async function watchable(path: string, dataDir: string): Promise<string> {
  if (!isAbsolute(path)) throw new ToolboxError("Give the whole path of the folder.");
  const real = await realpath(path).catch(() => "");
  if (!real || !(await stat(real)).isDirectory()) {
    throw new ToolboxError("There is no folder at this path.");
  }
  const way = relative(await realpath(dataDir).catch(() => dataDir), real);
  if (way === "" || (!way.startsWith("..") && !isAbsolute(way))) {
    throw new ToolboxError("RightThere keeps its own data there. Choose another folder.");
  }
  return real;
}

/** The files right inside a folder, the newest first. Links, hidden files and unfinished ones are left out. */
export async function lookInFolder(folder: string, now = Date.now()): Promise<Found[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => {
    throw new ToolboxError("The folder could not be read.");
  });
  const names = entries.filter((one) => one.isFile() && !UNFINISHED.test(one.name));
  if (names.length > MAX_FILES) {
    throw new ToolboxError("There are too many files in this folder. Choose a smaller one.");
  }
  const files = await Promise.all(
    names.map(async ({ name }) => {
      const info = await stat(join(folder, name)).catch(() => undefined);
      if (!info || now - info.mtimeMs < SETTLED_MS) return [];
      const shown = { file: name, size: `${Math.ceil(info.size / 1024)} KB` };
      return [{ at: info.mtimeMs, one: { id: `${name} ${Math.round(info.mtimeMs)}`, shown } }];
    }),
  );
  return files
    .flat()
    .sort((a, b) => b.at - a.at)
    .map(({ one }) => one);
}

/** Adds the words of a file, when it has some that can be read. */
export async function withWords(folder: string, { id, shown }: Found): Promise<Found> {
  const name = shown.file ?? "";
  try {
    const path = join(folder, name);
    if ((await stat(path)).size > MAX_READ_BYTES) return { id, shown };
    const { text } = extract(await readFile(path), name, MAX_FILE_CHARS);
    return { id, shown: { ...shown, text } };
  } catch {
    // A picture or a PDF is told about by its name.
    return { id, shown };
  }
}

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

/** Something that a waiting action would act on, and that others can change meanwhile. */
export interface Target {
  /** The same for every action on the same thing. */
  key: string;
  /** For the owner and the bot: "The email conversation". */
  what: string;
  /** For something in a connected app: the action that looks at it, and where its answer says that it changed. */
  look?: { slug: string; input: Record<string, unknown>; account?: string; marks: string[] };
  /** For something on this computer. */
  path?: string;
}

/** What each target looked like, by its key. */
export type Seen = Record<string, string>;

interface AppTarget {
  /** Where an action names it. The apps do not agree on one spelling. */
  ids: string[];
  what: string;
  slug: string;
  id: string;
  marks: string[];
  extra?: Record<string, unknown>;
  /** Arguments of the action that also say where it is. */
  keep?: string[];
}

const FILE: AppTarget = {
  ids: ["file_id", "fileId", "document_id", "documentId", "spreadsheet_id", "spreadsheetId"],
  what: "The file",
  slug: "GOOGLEDRIVE_GET_FILE_METADATA",
  id: "fileId",
  marks: ["modifiedTime", "trashed"],
  extra: { fields: "id,modifiedTime,trashed" },
};

/** Names from docs.composio.dev, December 2026. An answer without one of the marks counts as not checked. */
const APPS: Record<string, AppTarget[]> = {
  gmail: [
    {
      ids: ["thread_id", "threadId"],
      what: "The email conversation",
      slug: "GMAIL_FETCH_MESSAGE_BY_THREAD_ID",
      id: "thread_id",
      marks: ["messageId"],
    },
  ],
  googlecalendar: [
    {
      ids: ["event_id", "eventId"],
      what: "The event",
      slug: "GOOGLECALENDAR_EVENTS_GET",
      id: "event_id",
      marks: ["updated"],
      keep: ["calendar_id"],
    },
  ],
  googledrive: [FILE],
  notion: [
    {
      ids: ["page_id", "pageId"],
      what: "The page",
      slug: "NOTION_RETRIEVE_PAGE",
      id: "page_id",
      marks: ["last_edited_time"],
    },
  ],
};

/** More than this many are not looked at, so an action on many things is one that cannot be checked. */
export const MAX_TARGETS = 5;

const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);

/** What the actions of one Composio call act on. */
export function appTargets(list: unknown): Target[] {
  const found = new Map<string, Target>();
  for (const one of Array.isArray(list) ? list : []) {
    const { tool_slug: slug, arguments: given, account } = (one ?? {}) as Record<string, unknown>;
    if (typeof slug !== "string" || typeof given !== "object" || given === null) continue;
    const input = given as Record<string, unknown>;
    for (const app of APPS[slug.split("_")[0]?.toLowerCase() ?? ""] ?? []) {
      const id = app.ids.map((name) => textOf(input[name])).find(Boolean);
      if (!id) continue;
      const from = textOf(account) ?? textOf(input.account);
      const kept = (app.keep ?? []).flatMap((name) =>
        textOf(input[name]) ? [[name, input[name]] as const] : [],
      );
      const key = JSON.stringify([app.slug, from ?? "", id, ...kept]);
      found.set(key, {
        key,
        what: app.what,
        look: {
          slug: app.slug,
          input: { [app.id]: id, ...app.extra, ...Object.fromEntries(kept) },
          ...(from && { account: from }),
          marks: app.marks,
        },
      });
    }
  }
  return [...found.values()];
}

/**
 * Files and folders that an action of a local program names. A network path is left out: only asking
 * for it would make Windows sign in to a computer that somebody else chose.
 */
export function pathTargets(input: Record<string, unknown>): Target[] {
  const paths = Object.values(input)
    .flat()
    .filter((value): value is string => typeof value === "string" && value.length < 1000)
    .filter((value) => isAbsolute(value) && !/^[\\/]{2}/.test(value) && !/[\0\n]/.test(value));
  return [...new Set(paths)].map((path) => ({ key: path, what: `“${path}”`, path }));
}

/** Reads the marks out of an answer. Undefined when it says nothing that can be compared. */
export function readMarks(text: string, marks: string[]): string | undefined {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // Also one that was cut off, where the newest part may be missing.
    return undefined;
  }
  const found = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (typeof value !== "object" || value === null || depth > 12) return;
    for (const [name, inner] of Object.entries(value)) {
      if (marks.includes(name) && (typeof inner === "string" || typeof inner === "boolean")) {
        found.add(`${name}=${inner}`);
      } else walk(inner, depth + 1);
    }
  };
  walk(answer, 0);
  // The apps do not promise an order.
  return found.size > 0 ? hash([...found].sort().join("\n")) : undefined;
}

/** What a file, a folder or a git repository looks like now, without opening the files in it. */
export async function readPath(path: string): Promise<string | undefined> {
  try {
    const about = await stat(path);
    if (!about.isDirectory()) return `${about.mtimeMs}:${about.size}`;
    const head = await readFile(join(path, ".git", "HEAD"), "utf8").catch(() => undefined);
    if (head === undefined) return `folder:${about.mtimeMs}`;
    // Every commit, checkout and reset adds a line to this log.
    const log = await stat(join(path, ".git", "logs", "HEAD")).catch(() => undefined);
    return `git:${hash(head)}:${log?.size ?? 0}`;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : undefined;
  }
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

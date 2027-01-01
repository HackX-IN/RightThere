import { COMPOSIO_APPS } from "./app-catalog.ts";

/** The one Composio tool that the app itself calls, for what the owner does on its page. */
export const COMPOSIO_CONNECT = "COMPOSIO_MANAGE_CONNECTIONS";
export const COMPOSIO_SCHEMAS = "COMPOSIO_GET_TOOL_SCHEMAS";

/** The names of the fields that each action takes, out of Composio's answer. One it does not list is left out. */
export function readFieldNames(text: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const walk = (node: unknown, key = "", depth = 0): void => {
    if (typeof node !== "object" || node === null || depth > 8) return;
    const one = node as Record<string, unknown>;
    const schema = one.input_schema as Record<string, unknown> | null | undefined;
    const fields = typeof schema === "object" ? schema?.properties : undefined;
    if (typeof fields === "object" && fields !== null && !schema?.additionalProperties) {
      const slug = [one.tool_slug, one.slug, one.name, key].find(
        (name) => typeof name === "string" && /^[A-Z0-9]+(_[A-Z0-9]+)+$/.test(name),
      );
      const names = Object.keys(fields);
      if (slug && names.length > 0) found.set(String(slug), names);
      return;
    }
    for (const [name, inner] of Object.entries(one)) walk(inner, name, depth + 1);
  };
  try {
    walk(JSON.parse(text));
  } catch {
    // Not an answer we can read, so nothing is known.
  }
  return found;
}

export interface ComposioAccount {
  id: string;
  /** The owner's own name for it, or its address. Empty when Composio gives neither. */
  name: string;
}

export interface ComposioAnswer {
  /** The connected accounts of each app that the answer names. */
  accounts: Record<string, ComposioAccount[]>;
  /** Where the owner allows access, when a new connection was asked for. */
  url?: string;
}

const SLUGS: ReadonlySet<string> = new Set(COMPOSIO_APPS.map(({ slug }) => slug));
const WORKING = /^(active|connected)$/i;

const word = (value: unknown): string => (typeof value === "string" ? value.slice(0, 120) : "");

/** A link is opened only when it is Composio's own, because the text comes from outside. */
function allowLink(text: string): string | undefined {
  for (const [found] of text.matchAll(/https:\/\/[^\s"'<>)\]\\]+/g)) {
    const url = URL.parse(found);
    const host = url?.hostname ?? "";
    if (url && !url.username && (host === "composio.dev" || host.endsWith(".composio.dev"))) {
      return url.href;
    }
  }
  return undefined;
}

/**
 * Reads Composio's answer. Its exact shape is not published, so it is searched rather than
 * expected: an account is an object with an identifier and a working state, under the app's name.
 */
export function readComposioAnswer(text: string): ComposioAnswer {
  const accounts: ComposioAnswer["accounts"] = {};
  const walk = (node: unknown, app: string, depth: number): void => {
    if (depth > 12 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const one of node) walk(one, app, depth + 1);
      return;
    }
    const fields = node as Record<string, unknown>;
    const toolkit = word(fields.toolkit).toLowerCase();
    const here = SLUGS.has(toolkit) ? toolkit : app;
    const id = word(fields.account_id) || word(fields.connected_account_id) || word(fields.id);
    if (here && id && WORKING.test(word(fields.status))) {
      const user = (fields.user_info ?? {}) as Record<string, unknown>;
      const name = word(fields.alias) || word(user.email) || word(fields.email);
      const known = accounts[here] ?? [];
      if (!known.some((one) => one.id === id)) accounts[here] = [...known, { id, name }];
    }
    for (const [key, value] of Object.entries(fields)) {
      walk(value, SLUGS.has(key.toLowerCase()) ? key.toLowerCase() : here, depth + 1);
    }
  };
  const start = text.indexOf("{");
  try {
    walk(JSON.parse(text.slice(start, text.lastIndexOf("}") + 1)), "", 0);
  } catch {
    // Not JSON: only a link can be taken from it.
  }
  const url = allowLink(text);
  return { accounts, ...(url && { url }) };
}

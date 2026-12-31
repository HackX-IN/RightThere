import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Events } from "./events.ts";
import { visibleText } from "./visible.ts";

const ANSWER_MS = 10 * 60_000;
const MAX_WAITING = 5;
const MAX_FIELDS = 12;
const MAX_CHOICES = 50;
const MAX_TEXT = 4000;
/** Such a value belongs on the service's own page. MCP forbids asking for one like this. */
const SECRET =
  /pass(word|phrase|code)|secret|\btokens?\b|api[\s_-]?key|private[\s_-]?key|credential|\bpin\b|\botp\b|\bcv[vc]\b|card[\s_-]?number|(security|verification|login|one[\s-]time)[\s_-]?code|seed phrase/i;

export interface Field {
  name: string;
  label: string;
  hint: string;
  type: "text" | "number" | "yesno" | "choice" | "choices";
  required: boolean;
  options?: { value: string; label: string }[];
}

/** What a server wants to know before it goes on. Everything in it was written by the server. */
export type Asked =
  | { kind: "form"; message: string; fields: Field[] }
  | { kind: "link"; message: string; url: string };

export type Question = Asked & {
  id: string;
  threadId: string;
  bot: string;
  source: string;
  tool: string;
  expiresAt: number;
};

export type Values = Record<string, string | number | boolean | string[]>;
export type Reply = { action: "accept"; content?: Values } | { action: "decline" | "cancel" };

export class QuestionError extends Error {
  override name = "QuestionError";
}

const words = z.string().transform((text) => visibleText(text).slice(0, 300));
const options = z.array(z.string().max(300)).min(1).max(MAX_CHOICES);
const titled = z
  .array(z.object({ const: z.string().max(300), title: words }))
  .min(1)
  .max(MAX_CHOICES);
const field = z.object({
  type: z.enum(["string", "number", "integer", "boolean", "array"]),
  title: words.optional(),
  description: words.optional(),
  enum: options.optional(),
  enumNames: z.array(words).optional(),
  oneOf: titled.optional(),
  items: z.object({ enum: options.optional(), anyOf: titled.optional() }).optional(),
});
const form = z.object({
  message: z.string(),
  requestedSchema: z.object({
    properties: z.record(z.string().max(100), field),
    required: z.array(z.string()).optional(),
  }),
});
const link = z.object({ mode: z.literal("url"), message: z.string(), url: z.url().max(2000) });

/** Reads what a server asks. Undefined: this may not be asked, or not in this way. */
export function readAsked(params: unknown): Asked | undefined {
  const page = link.safeParse(params);
  if (page.success) {
    const url = new URL(page.data.url);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    return { kind: "link", message: said(page.data.message), url: url.href };
  }
  const read = form.safeParse(params);
  if (!read.success || (params as { mode?: unknown }).mode === "url") return undefined;
  const { properties, required = [] } = read.data.requestedSchema;
  const entries = Object.entries(properties);
  if (entries.length > MAX_FIELDS) return undefined;
  if (SECRET.test(read.data.message)) return undefined;
  const fields: Field[] = [];
  for (const [name, one] of entries) {
    if (
      SECRET.test(`${name.replace(/([a-z])([A-Z])/g, "$1 $2")} ${one.title} ${one.description}`)
    ) {
      return undefined;
    }
    const plain = (one.type === "array" ? one.items?.enum : one.enum)?.map((value, at) => ({
      value,
      label: one.enumNames?.[at] ?? visibleText(value),
    }));
    const named = (one.type === "array" ? one.items?.anyOf : one.oneOf)?.map((option) => ({
      value: option.const,
      label: option.title,
    }));
    const choices = named ?? plain;
    if (one.type === "array" && !choices) return undefined;
    fields.push({
      ...{ name, label: one.title || visibleText(name), hint: one.description ?? "" },
      required: required.includes(name),
      type:
        one.type === "array"
          ? "choices"
          : one.type === "boolean"
            ? "yesno"
            : one.type === "string"
              ? choices
                ? "choice"
                : "text"
              : "number",
      ...(choices && { options: choices }),
    });
  }
  return { kind: "form", message: said(read.data.message), fields };
}

const said = (message: string) => visibleText(message).slice(0, 2000);

/** Keeps only what was asked for, in the type it was asked in. Says what is wrong, or gives the values. */
export function readValues(fields: Field[], given: Values): Values | string {
  const values: Values = {};
  for (const { name, label, type, required, options: choices } of fields) {
    const value = Object.hasOwn(given, name) ? given[name] : undefined;
    const allowed = (one: unknown) => choices?.some((option) => option.value === one);
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
      if (required) return `“${label}” is needed.`;
      continue;
    }
    const fits =
      type === "yesno"
        ? typeof value === "boolean"
        : type === "number"
          ? Number.isFinite(value)
          : type === "choices"
            ? Array.isArray(value) && value.every(allowed)
            : typeof value === "string" &&
              value.length <= MAX_TEXT &&
              (type === "text" || allowed(value));
    if (!fits) return `“${label}” cannot be this.`;
    Object.defineProperty(values, name, { value, enumerable: true });
  }
  return values;
}

/**
 * Questions of tools that are running. Only the owner answers, in the app. They live in memory: a
 * restart ends the action that asked, too.
 */
export class Questions {
  readonly #events: Events;
  readonly #waiting = new Map<string, { question: Question; settle: (reply: Reply) => void }>();

  constructor(events: Events) {
    this.#events = events;
  }

  list(): Question[] {
    return [...this.#waiting.values()].map(({ question }) => question);
  }

  async ask(
    about: Pick<Question, "threadId" | "bot" | "source" | "tool">,
    asked: Asked,
    signal?: AbortSignal,
  ): Promise<Reply> {
    if (signal?.aborted || this.#waiting.size >= MAX_WAITING) return { action: "cancel" };
    const id = randomUUID();
    const question = { ...asked, ...about, id, expiresAt: Date.now() + ANSWER_MS };
    let timer: NodeJS.Timeout | undefined;
    let stop = () => {};
    try {
      return await new Promise<Reply>((settle) => {
        stop = () => settle({ action: "cancel" });
        timer = setTimeout(stop, ANSWER_MS).unref();
        signal?.addEventListener("abort", stop, { once: true });
        this.#waiting.set(id, { question, settle });
        this.#events.changed(about.threadId);
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      this.#waiting.delete(id);
      this.#events.changed(about.threadId);
    }
  }

  /** Returns the question, so that the answer can be written down without what was in it. */
  answer(id: string, given: Values | null): Question {
    const waiting = this.#waiting.get(id);
    if (!waiting) throw new QuestionError("This question is no longer open.");
    const { question, settle } = waiting;
    if (!given) settle({ action: "decline" });
    else if (question.kind === "link") settle({ action: "accept" });
    else {
      const content = readValues(question.fields, given);
      if (typeof content === "string") throw new QuestionError(content);
      settle({ action: "accept", content });
    }
    this.#waiting.delete(id);
    return question;
  }
}

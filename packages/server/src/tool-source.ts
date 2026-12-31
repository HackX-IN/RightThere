import type { ToolImage } from "@rightthere/llm";
import { z } from "zod";
import type { Asked, Reply } from "./questions.ts";

/** One action that a source offers, as it describes itself. */
export interface ToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The source says that this changes something. We believe this, but never the opposite. */
  changes: boolean;
  /** Only for our own tools: it changes nothing and sends nothing private, so it need not ask. */
  safe?: boolean;
}

export interface CallResult {
  text: string;
  isError?: boolean;
  /** Already checked by `readImage`. */
  images?: ToolImage[];
}

export interface Judged {
  /** What the owner is shown, with what RightThere itself knows about the call. */
  input: Record<string, unknown>;
  /**
   * "look": it only looks inside what was granted. "act": covered when the owner allowed the whole
   * task. "ask": always a card of its own.
   */
  needs: "look" | "act" | "ask";
  /** Names what was granted, so that a grant for one thing never counts for another. */
  grant: string;
}

/** Shows the owner what a running action wants to know. Stops waiting when the action does. */
export type AskOwner = (
  about: { threadId: string; botId: string; tool: string },
  asked: Asked,
  signal: AbortSignal,
) => Promise<Reply>;

/** Something that can act: an MCP server, an imported API, or a part of RightThere itself. */
export interface ToolSource {
  list(signal?: AbortSignal): Promise<ToolInfo[]>;
  /**
   * Runs one action, once. Throws `NotStartedError` only when it is certain that nothing happened;
   * after any other error it may have happened.
   */
  call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    botId?: string,
    /** The owner approved it, so it may take far longer than a look. */
    long?: boolean,
    /** The chat it is for. */
    threadId?: string,
  ): Promise<CallResult>;
  /**
   * For our own tools that work inside something the owner granted: how this one call is to be treated.
   * Throws `NotStartedError` when it may not even be asked for.
   */
  judge?(
    tool: string,
    input: Record<string, unknown>,
    caller: { threadId: string; botId: string },
    signal?: AbortSignal,
  ): Promise<Judged>;
  /**
   * Says why an action cannot work, before the owner is asked to allow it. Only what is certain now:
   * it runs again when the action runs.
   */
  refusal?(tool: string, input: Record<string, unknown>, botId?: string): string | undefined;
  /** Connects, so that the first action need not wait for it. Asks nothing. */
  warm?(): Promise<void>;
  /** Called when the source says that its list of tools is different now. */
  onToolsChanged?(listener: () => void): void;
  /** Lets this source ask the owner while an action of it runs. Without this it cannot. */
  onQuestion?(ask: AskOwner): void;
  /** For how long the source says that its newest list stays true. */
  readonly listMs?: number | undefined;
  close(): Promise<void>;
}

/** It began and did not end as it should. The message is ours, so the bot may read it. */
export class PartlyError extends Error {
  override name = "PartlyError";
}

export class NotStartedError extends Error {
  override name = "NotStartedError";
}

/** A rule of RightThere or of the owner forbids this. Nothing happened, and it is logged as refused. */
export class RefusedError extends NotStartedError {}

/** The source turned us away: the owner has to sign in again, or give it another key. */
export class SignInError extends NotStartedError {}

/** The source answered with an error. `untouched`: it turned the request away without acting. */
export class AnsweredError extends Error {
  override name = "AnsweredError";
  readonly untouched: boolean;
  constructor(message: string, untouched: boolean) {
    super(message);
    this.untouched = untouched;
  }
}

/** No answer in time, so what happened is not known. */
export class LateError extends Error {
  override name = "LateError";
}

/**
 * A pattern comes from the source, and a cruel one can keep the whole process busy for hours. The
 * source checks its own patterns. An argument may be called "pattern", so only text counts.
 */
function withoutPatterns(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutPatterns);
  if (typeof schema !== "object" || schema === null) return schema;
  const named = "patternProperties" in schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key, value]) => !(key === "pattern" && typeof value === "string"))
      // Without the patterns for names, any other name has to be let through too.
      .filter(([key]) => !named || !["patternProperties", "additionalProperties"].includes(key))
      .map(([key, value]) => [key, withoutPatterns(value)]),
  );
}

/** Says what is wrong with the arguments, or nothing. A schema we cannot read lets nothing through. */
export function findInputError(
  schema: Record<string, unknown>,
  input: unknown,
): string | undefined {
  let checker: z.ZodType;
  try {
    checker = z.fromJSONSchema(withoutPatterns(schema) as Parameters<typeof z.fromJSONSchema>[0]);
  } catch {
    return "RightThere cannot check this tool's arguments, so it cannot be used.";
  }
  const result = checker.safeParse(input);
  if (result.success) return undefined;
  return result.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`)
    .join("; ");
}

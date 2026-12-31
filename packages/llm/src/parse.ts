import { REDACTED_EMAIL } from "./redact.ts";

export function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return undefined;
  }
}

export function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function count(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

export function withoutEmails(message: string): string {
  return message.replace(/[^\s@<>"']+@[^\s@<>"']+/g, REDACTED_EMAIL);
}

export function isMissingFile(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

/** Goes between what a model writes before and after using a tool. */
export const PARAGRAPH = "\n\n";

/** For the model, when the way to a tool broke. Whether the tool ran is not known here. */
export const TOOL_FAILED = {
  text: "RightThere could not finish this call. Do not repeat it: tell the owner.",
  isError: true,
};

/** Ends a reply that the model could not finish, so that it does not look complete. */
export const CUT_OFF = "[The reply stops here because it reached the model's length limit.]";

/** The rounds of tool use in one reply, in case a model never stops asking. */
export const MAX_ROUNDS = 40;

/** The model called tools for as many rounds as a reply may have. */
export const NO_ANSWER = "The bot used tools without coming to an answer.";

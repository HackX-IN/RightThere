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

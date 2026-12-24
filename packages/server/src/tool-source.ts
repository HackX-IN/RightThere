import { z } from "zod";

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
}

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
  ): Promise<CallResult>;
  close(): Promise<void>;
}

export class NotStartedError extends Error {
  override name = "NotStartedError";
}

/** Says what is wrong with the arguments, or nothing. A schema we cannot read lets nothing through. */
export function findInputError(
  schema: Record<string, unknown>,
  input: unknown,
): string | undefined {
  let checker: z.ZodType;
  try {
    checker = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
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

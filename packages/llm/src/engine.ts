/** A way for a bot to think: an official CLI signed in by the owner, or an API key. */
export interface Engine {
  readonly id: string;
  status(signal?: AbortSignal): Promise<EngineStatus>;
  /** The models the owner can pick, best default first. */
  models(signal?: AbortSignal): Promise<ModelInfo[]>;
  /** Streams one reply. Aborting the signal stops the work and rejects with the abort reason. */
  run(request: EngineRequest, signal?: AbortSignal): AsyncIterable<EngineEvent>;
}

export interface ModelInfo {
  id: string;
  label: string;
  /** What it is good at, in a few words. */
  hint?: string;
}

export type EngineStatus =
  /** Only a CLI has a version, and only a plan has a name. */
  | { state: "ready"; version?: string; plan?: string }
  | { state: "not_installed" }
  /** For a provider with an API key: there is no key, or the provider refused it. */
  | { state: "signed_out"; version?: string }
  | { state: "error"; message: string };

export interface ToolSpec {
  /** Letters, digits, "_" and "-", at most 46 characters: some engines add a prefix. */
  name: string;
  description: string;
  /** JSON Schema of an object. */
  inputSchema: Record<string, unknown>;
}

export interface ToolResult {
  text: string;
  isError?: boolean;
}

/** An engine only passes on what the model asks for. `call` decides whether anything happens. */
export interface Tools {
  specs: ToolSpec[];
  /** Never rejects for a refused or failed tool: it says so in the result. */
  call(name: string, input: unknown): Promise<ToolResult>;
}

export interface EngineRequest {
  model: string;
  system: string;
  prompt: string;
  /**
   * Some CLIs tell the model the email of the signed-in account. It is removed from replies unless
   * this is set. Set it only when the owner alone will see the reply.
   */
  revealAccountEmail?: boolean;
  /** What the model may call. Left out, it can only write. */
  tools?: Tools;
}

export type EngineEvent =
  { type: "text"; text: string } | { type: "done"; inputTokens: number; outputTokens: number };

export type EngineErrorCode =
  | "not_installed"
  | "signed_out"
  /** The plan's allowance is used up for now. */
  | "usage_limit"
  /** The provider will not count this use against the plan. Never retry or bill silently. */
  | "plan_refused"
  | "timeout"
  | "failed";

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  /** True when the message is in our own words and says more than the code. */
  readonly forOwner: boolean;

  constructor(code: EngineErrorCode, message: string, forOwner = false) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.forOwner = forOwner;
  }
}

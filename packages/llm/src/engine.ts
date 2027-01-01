/** A way for a bot to think: an official CLI signed in by the owner, or an API key. */
export interface Engine {
  readonly id: string;
  status(signal?: AbortSignal): Promise<EngineStatus>;
  /** The models the owner can pick, best default first. */
  models(signal?: AbortSignal): Promise<ModelInfo[]>;
  /** Streams one reply. Aborting the signal stops the work and rejects with the abort reason. */
  run(request: EngineRequest, signal?: AbortSignal): AsyncIterable<EngineEvent>;
  /**
   * Gets ready for a `run` with the same model, effort, system prompt and tools that is likely to
   * come soon, so that its first words come sooner. Costs nothing when none comes. The prompt may
   * still lack the new words.
   */
  prepare?(request: Omit<EngineRequest, "prompt"> & { prompt?: string }): void;
  /**
   * The model that decides what the owner is asked about, where the provider has one that is both
   * quick and careful. Name one only after `steps-live.ts` and `actions-live.ts` passed with it: it is
   * not examined again. Left out: each bot's own model decides, once it has passed the exam.
   */
  readonly judge?: string;
  /**
   * The model that works in programs in place of this one, when this one is too small to keep windows
   * and buttons apart. Nothing when it can do that itself. See `programs-live.ts`.
   */
  handier?(model: string): string | undefined;
  /**
   * The model for meetings, whatever the bot uses elsewhere: quick, careful with misheard words, and
   * cheap enough to answer for an hour. Out of the models the owner has. Nothing keeps the bot's own.
   */
  readonly forMeetings?: ((models: ModelInfo[]) => string | undefined) | undefined;
  /** Keeps what it read last, so a question about something else in between costs the next reply time. */
  readonly readsAhead?: boolean;
  /** Ends what `prepare` started and removes what it wrote. */
  close?(): Promise<void>;
  /** Searches the web on the owner's plan. Left out where the provider has no such thing. */
  search?(query: string, signal?: AbortSignal): Promise<FoundOnWeb>;
}

export interface ModelInfo {
  id: string;
  label: string;
  /** What it is good at, in a few words. */
  hint?: string;
  /** How hard it can be asked to think, from the least to the most. Left out: there is no choice. */
  efforts?: string[];
  /** A newer version of it is in the list. */
  older?: boolean;
  /** What it can look at besides text. Left out: the provider does not say. */
  accepts?: Accepts[];
}

/** The model with the highest version whose whole name fits. `named` holds the version as its first group. */
export function newest(models: ModelInfo[], named: RegExp): string | undefined {
  const versions = models.flatMap(({ id }) => {
    const version = named.exec(id)?.[1];
    return version ? [{ id, version }] : [];
  });
  versions.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }));
  return versions[0]?.id;
}

export type Accepts = "image" | "pdf";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export const PDF_TYPE = "application/pdf";

/** A photo or a file that goes to the model beside the prompt. */
export interface Attachment {
  name: string;
  type: (typeof IMAGE_TYPES)[number] | typeof PDF_TYPE;
  data: Uint8Array;
}

/** Values go into a command line, so anything else is dropped. */
export const isEffort = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z]{1,20}$/.test(value);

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
  /** What it gives back is soon out of date, such as a picture of a window. Old ones may be let go. */
  passing?: boolean;
  /** It only looks something up, so several of them may run at the same time. Some depend on the input. */
  reads?: boolean | ((input: unknown) => boolean);
}

/** A picture that a tool gave back. It is only ever held in memory. */
export interface ToolImage {
  type: "image/png" | "image/jpeg";
  data: Uint8Array;
}

export interface ToolResult {
  text: string;
  isError?: boolean;
  /** Only for a model that sees images, and never beside `isError`. The text says what they are. */
  images?: ToolImage[];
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
  /** How `prompt` begins: the parts, on lines of their own, that the next request will repeat. */
  settled?: string[];
  /** In the order in which the prompt speaks of them. Only what the model `accepts`. */
  files?: Attachment[];
  /** One of the model's `efforts`. Left out, the provider decides. */
  effort?: string;
  /** Somebody waits for the first words. A provider with a level below `effort` may use that one. */
  hurry?: boolean;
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

/** What a provider's own web search found. All of it is text from outside. */
export interface FoundOnWeb {
  pages: { title: string; url: string }[];
  /** What the pages say, in short. */
  summary: string;
}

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

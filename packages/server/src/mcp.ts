import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import {
  type CallToolResult,
  Client,
  isInputRequiredResult,
  type OAuthClientProvider,
  ProtocolError,
  ProtocolErrorCode,
  SdkError,
  SdkErrorCode,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { cliEnv, findCli, type ToolImage } from "@rightthere/llm";
import { z } from "zod";
import { guardedFetch, isLocalHost } from "./guarded-fetch.ts";
import { type Reply, readAsked } from "./questions.ts";
import { readImage } from "./tool-images.ts";
import {
  AnsweredError,
  type AskOwner,
  type CallResult,
  findInputError,
  LateError,
  NotStartedError,
  SignInError,
  type ToolInfo,
  type ToolSource,
} from "./tool-source.ts";
import { visibleText } from "./visible.ts";

const CONNECT_TIMEOUT_MS = 30_000;
const CALL_TIMEOUT_MS = 120_000;
const APPROVED_TIMEOUT_MS = 10 * 60_000;
/** A server that reports progress keeps its time, but not for ever. */
const MAX_CALL_MS = 15 * 60_000;
const MAX_ERROR = 1_000;
/** How long an old server may think about whether it knows the newest protocol. */
const PROBE_MS = 10_000;
const MAX_ROUNDS = 5;
const IDLE_MS = 5 * 60_000;
const MAX_TOOLS = 200;
const MAX_TEXT = 100_000;
/** Names and schemas go into every request to a model, so a server cannot make them endless. */
const MAX_NAME = 128;
const MAX_SCHEMA = 50_000;
const SIGN_IN = "This server needs you to sign in or to give it another key.";

export interface HttpServer {
  url: string;
  headers?: Record<string, string>;
  auth?: OAuthClientProvider;
}

/** A program the owner listed by hand in the allowlist file. */
export interface ProgramServer {
  command: string;
  args: string[];
  env: Record<string, string>;
}

type Transport = Parameters<Client["connect"]>[0];

type Definition = Pick<
  Awaited<ReturnType<Client["listTools"]>>["tools"][number],
  "name" | "inputSchema"
>;

/** A call that is running, and whom to ask when the server wants to know something. */
interface Running {
  ask(params: unknown): Promise<Reply>;
}

/** Keeps one connection to an MCP server while it is in use. */
export class McpSource implements ToolSource {
  readonly #open: () => Transport;
  readonly #connectMs: number;
  #client: Promise<Client> | undefined;
  #idle: NodeJS.Timeout | undefined;
  #busy = 0;
  #changed: (() => void) | undefined;
  #askOwner: AskOwner | undefined;
  readonly #running = new Set<Running>();
  readonly #definitions = new Map<string, Definition>();
  readonly #answers = new Map<string, Record<string, unknown>>();
  /** Whether to try the protocol of 2026, which has no session and no handshake. */
  #modern: boolean;
  listMs: number | undefined;

  constructor(open: () => Transport, connectMs = CONNECT_TIMEOUT_MS, modern = false) {
    this.#open = open;
    this.#connectMs = connectMs;
    this.#modern = modern;
  }

  static http({ url, headers, auth }: HttpServer, connectMs?: number): McpSource {
    const { origin, hostname } = new URL(url);
    // Typing a local address is the owner's choice. A public name gets no such trust, because it
    // could later point into this network.
    const local = isLocalHost(hostname) && { trustedOrigin: origin };
    return new McpSource(
      () =>
        new StreamableHTTPClientTransport(new URL(url), {
          fetch: guardedFetch({ ...local, timeoutMs: 0 }) as typeof fetch,
          ...(headers && { requestInit: { headers } }),
          ...(auth && { authProvider: auth }),
        }),
      connectMs,
      true,
    );
  }

  /** Speaks the older protocol, because trying the newest would start the program twice. */
  static program({ command, args, env }: ProgramServer): McpSource {
    return new McpSource(() => {
      const program = findProgram(command);
      if (!program) throw new NotStartedError(`"${command}" is not installed on this computer.`);
      return new StdioClientTransport({
        command: program.command,
        args: [...program.args, ...args],
        // Only what programs need to start, plus what the owner wrote for this one.
        env: { ...cliEnv(process.env, []), ...env },
        cwd: tmpdir(),
        stderr: "ignore",
      });
    });
  }

  onToolsChanged(listener: () => void): void {
    this.#changed = listener;
  }

  onQuestion(ask: AskOwner): void {
    this.#askOwner = ask;
  }

  async warm(): Promise<void> {
    await this.#use(async () => {});
  }

  async list(signal?: AbortSignal): Promise<ToolInfo[]> {
    return this.#use(async (client) => {
      const listed = await client.listTools(undefined, {
        timeout: CONNECT_TIMEOUT_MS,
        // Asking is always on purpose. How long the answer keeps is for the caller to use.
        cacheMode: "refresh",
        ...(signal && { signal }),
      });
      this.listMs = typeof listed.ttlMs === "number" ? listed.ttlMs : undefined;
      const tools = listed.tools.filter(isUsable).slice(0, MAX_TOOLS);
      this.#definitions.clear();
      this.#answers.clear();
      for (const { name, inputSchema, outputSchema } of tools) {
        this.#definitions.set(name, { name, inputSchema });
        if (outputSchema && JSON.stringify(outputSchema).length <= MAX_SCHEMA) {
          this.#answers.set(name, outputSchema as Record<string, unknown>);
        }
      }
      return tools.map((tool) => ({
        name: tool.name,
        description: (tool.description ?? tool.title ?? "").slice(0, 4000),
        inputSchema: tool.inputSchema as Record<string, unknown>,
        changes:
          tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true,
        safe: tool.annotations?.readOnlyHint === true && !tool.annotations.destructiveHint,
      }));
    }, signal);
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    botId?: string,
    long?: boolean,
    threadId?: string,
  ): Promise<CallResult> {
    const about = botId && threadId ? { botId, threadId, tool } : undefined;
    return this.#use(async (client) => {
      const clock = new Clock(long ? APPROVED_TIMEOUT_MS : CALL_TIMEOUT_MS, signal);
      const running: Running = {
        ask: async (params) => {
          const asked = readAsked(params);
          if (!asked) return { action: "decline" };
          if (!about || !this.#askOwner) return { action: "cancel" };
          clock.pause();
          try {
            return await this.#askOwner(about, asked, clock.signal);
          } finally {
            clock.restart();
          }
        },
      };
      this.#running.add(running);
      try {
        const result = await this.#rounds(client, { name: tool, arguments: input }, running, clock);
        const schema = this.#answers.get(tool);
        return { ...readContent(result, schema), isError: result.isError === true };
      } catch (error) {
        throw clock.late ? new LateError("Too slow.") : explained(error);
      } finally {
        this.#running.delete(running);
        clock.pause();
      }
    }, signal);
  }

  /** A server of 2026 answers with a question, and wants the same call again with what was said. */
  async #rounds(
    client: Client,
    call: { name: string; arguments: Record<string, unknown> },
    running: Running,
    clock: Clock,
  ): Promise<CallToolResult> {
    const definition = this.#definitions.get(call.name);
    let more = {};
    for (let round = 0; round <= MAX_ROUNDS; round++) {
      const result: unknown = await client.callTool({ ...call, ...more } as typeof call, {
        timeout: MAX_CALL_MS,
        // Asking for progress is what lets a busy server start the clock again.
        onprogress: () => clock.restart(),
        maxTotalTimeout: MAX_CALL_MS,
        signal: clock.signal,
        allowInputRequired: true,
        // Without the schema of the answer: the SDK throws one that does not fit away, and reports it
        // like a call that was never carried out.
        ...(definition && { toolDefinition: definition }),
      });
      if (!isInputRequiredResult(result)) return result as CallToolResult;
      const replies: Record<string, Reply> = {};
      for (const [key, { method, params }] of Object.entries(result.inputRequests ?? {})) {
        if (method !== "elicitation/create") {
          throw new AnsweredError("It asked for something that RightThere does not give.", false);
        }
        replies[key] = await running.ask(params);
      }
      clock.signal.throwIfAborted();
      const { requestState } = result;
      more = {
        ...(Object.keys(replies).length > 0 && { inputResponses: replies }),
        ...(requestState !== undefined && { requestState }),
      };
      // It only asked to come back later.
      if (Object.keys(replies).length === 0) await setTimeout(1000, undefined, clock);
    }
    throw new AnsweredError("It kept asking questions and never finished.", false);
  }

  async close(): Promise<void> {
    clearTimeout(this.#idle);
    const client = this.#client;
    this.#client = undefined;
    await (await client?.catch(() => undefined))?.close().catch(() => {});
  }

  async #use<T>(work: (client: Client) => Promise<T>, signal?: AbortSignal): Promise<T> {
    clearTimeout(this.#idle);
    this.#busy++;
    try {
      if (!this.#client) {
        const opening = this.#connect(() => {
          // An old connection that closes late must not take the new one with it.
          if (this.#client === opening) this.#client = undefined;
        });
        this.#client = opening;
        opening.catch(() => {
          if (this.#client === opening) this.#client = undefined;
        });
      }
      const client = await orStopped(this.#client, signal);
      try {
        return await work(client);
      } catch (error) {
        // The server turned the request away before looking at it.
        if (isRefusal(error)) throw new SignInError(SIGN_IN);
        // A server that restarted no longer knows this session. The next call opens a new one.
        if ((error as { data?: { status?: unknown } }).data?.status === 404) await this.close();
        throw error;
      }
    } finally {
      this.#busy--;
      if (this.#busy === 0) {
        clearTimeout(this.#idle);
        this.#idle = globalThis.setTimeout(() => void this.close(), IDLE_MS).unref();
      }
    }
  }

  async #connect(closed: () => void): Promise<Client> {
    if (!this.#modern) return this.#connectAs("legacy", closed);
    try {
      const client = await this.#connectAs("auto", closed);
      this.#modern = client.getProtocolEra() === "modern";
      return client;
    } catch (error) {
      if (error instanceof SignInError) throw error;
      // Some older servers break on a question they do not know. Connecting changes nothing there.
      const client = await this.#connectAs("legacy", closed);
      this.#modern = false;
      return client;
    }
  }

  async #connectAs(mode: "auto" | "legacy", closed: () => void): Promise<Client> {
    const client = new Client(
      { name: "RightThere", version: "0.0.0" },
      {
        // A server may ask the owner something. It may not ask us for a model or for files.
        capabilities: this.#askOwner ? { elicitation: { form: {}, url: {} } } : {},
        versionNegotiation: { mode, probe: { timeoutMs: Math.min(PROBE_MS, this.#connectMs) } },
        inputRequired: { autoFulfill: false },
        listChanged: { tools: { autoRefresh: false, onChanged: () => this.#changed?.() } },
      },
    );
    if (this.#askOwner) {
      client.setRequestHandler("elicitation/create", async ({ params }) => {
        // An older server does not say which action it asks for, so with two running nobody knows.
        const [running, another] = this.#running;
        return running && !another ? running.ask(params) : { action: "cancel" };
      });
    }
    client.onclose = closed;
    let timer: NodeJS.Timeout | undefined;
    try {
      // The SDK's own limit covers only the first of the messages that open a connection.
      const late = new Promise<never>((_, reject) => {
        timer = globalThis.setTimeout(() => reject(new Error("Too slow.")), this.#connectMs);
      });
      await Promise.race([client.connect(this.#open(), { timeout: this.#connectMs }), late]);
      return client;
    } catch (error) {
      await client.close().catch(() => {});
      if (error instanceof NotStartedError) throw error;
      throw isRefusal(error)
        ? new SignInError(SIGN_IN)
        : new NotStartedError("This server could not be reached.");
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The time that a call may stay silent. It stands still while the owner is asked something. */
class Clock {
  readonly #ms: number;
  readonly #stop = new AbortController();
  readonly signal: AbortSignal;
  #timer: NodeJS.Timeout | undefined;
  late = false;

  constructor(ms: number, signal?: AbortSignal) {
    this.#ms = ms;
    this.signal = signal ? AbortSignal.any([signal, this.#stop.signal]) : this.#stop.signal;
    this.restart();
  }

  pause(): void {
    clearTimeout(this.#timer);
  }

  restart(): void {
    this.pause();
    this.#timer = globalThis.setTimeout(() => {
      this.late = true;
      this.#stop.abort(new LateError("Too slow."));
    }, this.#ms);
  }
}

/** The connection, unless the owner stops the reply first. Others may still be waiting for it. */
async function orStopped<T>(opening: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return opening;
  let stop = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(new NotStartedError("This was stopped."));
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
  });
  try {
    return await Promise.race([opening, stopped]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** The owner decides by the name, so it cannot hold signs that hide or rearrange it. */
function isUsable({ name, inputSchema }: { name: string; inputSchema: unknown }): boolean {
  return (
    name.length <= MAX_NAME &&
    visibleText(name) === name &&
    !/[\n\t]/.test(name) &&
    JSON.stringify(inputSchema).length <= MAX_SCHEMA
  );
}

/** The SDK's error as one of ours. A broken connection stays as it is. */
function explained(error: unknown): unknown {
  if (error instanceof ProtocolError) {
    const untouched =
      error.code === ProtocolErrorCode.InvalidParams ||
      error.code === ProtocolErrorCode.MethodNotFound;
    return new AnsweredError(error.message.slice(0, MAX_ERROR), untouched);
  }
  const late = error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout;
  return late ? new LateError("Too slow.") : error;
}

function isRefusal(error: unknown): boolean {
  if (error instanceof UnauthorizedError) return true;
  const status = (error as { data?: { status?: unknown } } | undefined)?.data?.status;
  return status === 401 || status === 403;
}

/** The part of an answer that a tool described before, or undefined when it does not keep to that. */
function structured(result: CallToolResult, schema?: Record<string, unknown>): string | undefined {
  const { structuredContent: data, isError } = result;
  if (data === undefined || isError || !schema) return undefined;
  return findInputError(schema, data) === undefined ? JSON.stringify(data) : undefined;
}

function readContent(result: CallToolResult, schema?: Record<string, unknown>): CallResult {
  const blocks = (Array.isArray(result.content) ? result.content : []) as Record<string, unknown>[];
  const images: ToolImage[] = [];
  let pictures = 0;
  const text = blocks
    .map((block) => {
      if (block.type === "text") return String(block.text);
      if (block.type === "resource_link") return `[Link: ${String(block.uri)}]`;
      if (block.type === "image") {
        const { image, note } = readImage(block.data, ++pictures);
        if (image) images.push(image);
        return note;
      }
      const resource = block.resource as { text?: unknown } | undefined;
      if (typeof resource?.text === "string") return resource.text;
      return `[${String(block.type)}: not shown]`;
    })
    .join("\n\n");
  const answer =
    structured(result, schema) ||
    text ||
    (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
  return {
    text: answer.slice(0, MAX_TEXT) || "(empty answer)",
    ...(images.length > 0 && { images }),
  };
}

/**
 * Finds a real program. On Windows `npx` is a script that only a shell can run, so Node runs the
 * file behind it instead.
 */
function findProgram(name: string): { command: string; args: string[] } | undefined {
  const found = findCli(name);
  if (found) return { command: found, args: [] };
  const node = name === "npx" ? findCli("node") : undefined;
  const script = node && join(dirname(node), "node_modules", "npm", "bin", "npx-cli.js");
  return script && existsSync(script) ? { command: node, args: [script] } : undefined;
}

export const PROGRAMS_FILE = "programs.json";

const programsSchema = z.object({
  mcpServers: z.record(
    z.string().regex(/^[\w-]{1,30}$/),
    z.object({
      command: z.string().regex(/^[\w.-]+$/, "Use only the program's name, without a path."),
      args: z.array(z.string()).default([]),
      env: z.record(z.string(), z.string()).default({}),
    }),
  ),
});

/**
 * Programs that may run as tools. Only a file on this computer can list one: the app and its API
 * cannot, so a stolen access key cannot start a program.
 */
export async function readPrograms(dataDir: string): Promise<Record<string, ProgramServer>> {
  let text: string;
  try {
    text = await readFile(join(dataDir, PROGRAMS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new NotStartedError(`${PROGRAMS_FILE} could not be read.`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new NotStartedError(`${PROGRAMS_FILE} is not valid JSON.`);
  }
  const parsed = programsSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new NotStartedError(`${PROGRAMS_FILE}, ${issue?.path.join(".")}: ${issue?.message}`);
  }
  return parsed.data.mcpServers;
}

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  Client,
  type OAuthClientProvider,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { cliEnv, findCli } from "@rightthere/llm";
import { z } from "zod";
import { guardedFetch, isLocalHost } from "./guarded-fetch.ts";
import { type CallResult, NotStartedError, type ToolInfo, type ToolSource } from "./tool-source.ts";
import { visibleText } from "./visible.ts";

const CONNECT_TIMEOUT_MS = 30_000;
const CALL_TIMEOUT_MS = 120_000;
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

/** Keeps one connection to an MCP server while it is in use. */
export class McpSource implements ToolSource {
  readonly #open: () => Transport;
  readonly #connectMs: number;
  #client: Promise<Client> | undefined;
  #idle: NodeJS.Timeout | undefined;
  #busy = 0;

  constructor(open: () => Transport, connectMs = CONNECT_TIMEOUT_MS) {
    this.#open = open;
    this.#connectMs = connectMs;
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
    );
  }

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

  async list(signal?: AbortSignal): Promise<ToolInfo[]> {
    return this.#use(async (client) => {
      const { tools } = await client.listTools(undefined, {
        timeout: CONNECT_TIMEOUT_MS,
        ...(signal && { signal }),
      });
      return tools
        .filter(isUsable)
        .slice(0, MAX_TOOLS)
        .map((tool) => ({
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
  ): Promise<CallResult> {
    return this.#use(async (client) => {
      const result = await client.callTool(
        { name: tool, arguments: input },
        { timeout: CALL_TIMEOUT_MS, ...(signal && { signal }) },
      );
      return { text: readContent(result), isError: result.isError === true };
    }, signal);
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
        if (isRefusal(error)) throw new NotStartedError(SIGN_IN);
        // A server that restarted no longer knows this session. The next call opens a new one.
        if ((error as { data?: { status?: unknown } }).data?.status === 404) await this.close();
        throw error;
      }
    } finally {
      this.#busy--;
      if (this.#busy === 0) {
        clearTimeout(this.#idle);
        this.#idle = setTimeout(() => void this.close(), IDLE_MS).unref();
      }
    }
  }

  async #connect(closed: () => void): Promise<Client> {
    // No capabilities: a server may not ask us for a model, files or answers from the owner.
    const client = new Client({ name: "RightThere", version: "0.0.0" }, { capabilities: {} });
    client.onclose = closed;
    let timer: NodeJS.Timeout | undefined;
    try {
      // The SDK's own limit covers only the first of the messages that open a connection.
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Too slow.")), this.#connectMs);
      });
      await Promise.race([client.connect(this.#open(), { timeout: this.#connectMs }), late]);
      return client;
    } catch (error) {
      await client.close().catch(() => {});
      if (error instanceof NotStartedError) throw error;
      throw isRefusal(error)
        ? new NotStartedError(SIGN_IN)
        : new NotStartedError("This server could not be reached.");
    } finally {
      clearTimeout(timer);
    }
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

function isRefusal(error: unknown): boolean {
  if (error instanceof UnauthorizedError) return true;
  const status = (error as { data?: { status?: unknown } } | undefined)?.data?.status;
  return status === 401 || status === 403;
}

function readContent(result: { content?: unknown; structuredContent?: unknown }): string {
  const blocks = Array.isArray(result.content) ? result.content : [];
  const text = blocks
    .map((block: Record<string, unknown>) => {
      if (block.type === "text") return String(block.text);
      if (block.type === "resource_link") return `[Link: ${String(block.uri)}]`;
      const resource = block.resource as { text?: unknown } | undefined;
      if (typeof resource?.text === "string") return resource.text;
      return `[${String(block.type)}: not shown]`;
    })
    .join("\n\n");
  const answer = text || (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
  return answer.slice(0, MAX_TEXT) || "(empty answer)";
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

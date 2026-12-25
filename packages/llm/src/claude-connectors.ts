import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { tmpdir } from "node:os";
import { type CliCommand, cliEnv, findCli, startCli, stopCli } from "./cli-process.ts";
import { EngineError } from "./engine.ts";
import { parseObject } from "./parse.ts";

/** No built-in tools and no message, so no model ever runs in this process and no usage is spent. */
const ARGS = [
  ...["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
  ...["--tools", "", "--setting-sources", "", "--disable-slash-commands"],
  ...["--no-session-persistence", "--model", "haiku"],
];
const ANSWER_MS = 20_000;
const CALL_MS = 120_000;
/** Claude Code reaches the accounts one after the other once it has started. */
const READY_MS = 15_000;
const LOOK_AGAIN_MS = 400;
const IDLE_MS = 5 * 60_000;
const MAX_LINE = 20_000_000;

export interface ClaudeConnector {
  /** As Claude shows it, such as "Gmail". */
  name: string;
  state: "connected" | "needs_sign_in" | "starting" | "off";
  tools: string[];
}

export interface ConnectorAnswer {
  text: string;
  isError: boolean;
}

/** Nothing was sent: the program is missing, or the account is not connected. */
export class ConnectorUnavailableError extends Error {
  override name = "ConnectorUnavailableError";
}

const PREFIX = "claude.ai ";
const STATES: Record<string, ClaudeConnector["state"]> = {
  connected: "connected",
  pending: "starting",
  "needs-auth": "needs_sign_in",
};

/**
 * The apps that the owner connected to their Claude account. The owner's own `claude` program keeps
 * the sign-ins and makes each call; no token ever reaches RightThere. Its control messages are not
 * documented, so everything it answers is checked, and a surprise means "not available".
 */
export class ClaudeConnectors {
  readonly #options: { cli?: CliCommand; env?: NodeJS.ProcessEnv };
  #child: ChildProcessWithoutNullStreams | undefined;
  #waiting = new Map<string, (answer: Record<string, unknown> | undefined) => void>();
  #count = 0;
  #idle: NodeJS.Timeout | undefined;

  constructor(options: { cli?: CliCommand; env?: NodeJS.ProcessEnv } = {}) {
    this.#options = options;
  }

  /** Waits a little for `wanted`, which may still be starting. */
  async list(wanted?: string, signal?: AbortSignal): Promise<ClaudeConnector[]> {
    const until = Date.now() + READY_MS;
    for (;;) {
      const found = readConnectors(await this.#ask({ subtype: "mcp_status" }, ANSWER_MS, signal));
      const one = found.find(({ name }) => name === wanted);
      // Right after the start the list is still empty.
      const settled = wanted ? one && one.state !== "starting" : found.length > 0;
      if (settled || Date.now() > until) return found;
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
      signal?.throwIfAborted();
    }
  }

  /** Runs one tool of one connected app, once. */
  async call(
    connector: string,
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<ConnectorAnswer> {
    const found = (await this.list(connector, signal)).find(({ name }) => name === connector);
    if (found?.state !== "connected" || !found.tools.includes(tool)) {
      throw new ConnectorUnavailableError(`${connector} is not connected in the Claude account.`);
    }
    const server = `${PREFIX}${connector}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const answer = await this.#ask(
      { subtype: "mcp_call", tool: `mcp__${server}__${tool}`, arguments: input },
      CALL_MS,
      signal,
    );
    if (answer.subtype !== "success") {
      return { text: String(answer.error ?? "It did not work."), isError: true };
    }
    const { content, structuredContent } = record(answer.response);
    const text = typeof content === "string" ? content : content ? JSON.stringify(content) : "";
    return { text: text || JSON.stringify(structuredContent ?? {}), isError: false };
  }

  /**
   * Forgets what it knows, so that an app connected a moment ago is seen. Does nothing while a call
   * runs: cutting that off would leave open whether an email went out.
   */
  async restart(): Promise<void> {
    if (this.#waiting.size === 0) await this.close();
  }

  async close(): Promise<void> {
    clearTimeout(this.#idle);
    const child = this.#child;
    this.#drop(child);
    if (child) await stopCli(child);
  }

  #start(): ChildProcessWithoutNullStreams {
    if (this.#child) return this.#child;
    const env = this.#options.env ?? process.env;
    const path = this.#options.cli ? undefined : findCli("claude", env);
    const cli = this.#options.cli ?? (path ? { command: path } : undefined);
    if (!cli) throw new ConnectorUnavailableError("Claude Code is not installed.");
    const child = startCli(cli, ARGS, {
      cwd: tmpdir(),
      env: {
        ...cliEnv(env, ["CLAUDE_CONFIG_DIR"]),
        DISABLE_AUTOUPDATER: "1",
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
      },
    });
    this.#child = child;
    let rest = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      if (rest.length > MAX_LINE) void stopCli(child);
      for (const line of lines) {
        const message = parseObject(line);
        if (message?.type !== "control_response") continue;
        const response = record(message.response);
        this.#waiting.get(String(response.request_id))?.(response);
      }
    });
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.once("error", () => this.#drop(child));
    child.once("close", () => this.#drop(child));
    this.#send(child, "start", { subtype: "initialize" });
    return child;
  }

  #drop(child: ChildProcessWithoutNullStreams | undefined): void {
    if (this.#child !== child) return;
    this.#child = undefined;
    const waiting = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const answer of waiting) answer(undefined);
  }

  #send(child: ChildProcessWithoutNullStreams, id: string, request: Record<string, unknown>) {
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: id, request })}\n`);
  }

  #ask(
    request: Record<string, unknown>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    signal?.throwIfAborted();
    const child = this.#start();
    clearTimeout(this.#idle);
    const id = `c${++this.#count}`;
    return new Promise((resolve, reject) => {
      const finish = (then: () => void) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.#waiting.delete(id);
        clearTimeout(this.#idle);
        if (this.#waiting.size === 0) {
          this.#idle = setTimeout(() => void this.restart(), IDLE_MS).unref();
        }
        then();
      };
      const onAbort = () => finish(() => reject(signal?.reason));
      const timer = setTimeout(
        () => finish(() => reject(new EngineError("timeout", "Claude Code did not answer."))),
        timeoutMs,
      );
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#waiting.set(id, (answer) =>
        finish(() =>
          answer ? resolve(answer) : reject(new EngineError("failed", "Claude Code stopped.")),
        ),
      );
      this.#send(child, id, request);
    });
  }
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function readConnectors(answer: Record<string, unknown>): ClaudeConnector[] {
  const servers = record(answer.response).mcpServers;
  if (!Array.isArray(servers)) return [];
  return servers.map(record).flatMap(({ name, status, tools }) =>
    typeof name === "string" && name.startsWith(PREFIX)
      ? [
          {
            name: name.slice(PREFIX.length),
            state: STATES[String(status)] ?? "off",
            tools: (Array.isArray(tools) ? tools : [])
              .map((tool) => record(tool).name)
              .filter((tool) => typeof tool === "string"),
          },
        ]
      : [],
  );
}

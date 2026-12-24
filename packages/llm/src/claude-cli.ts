// Adapted from Rakazo (Apache-2.0) and changed. See NOTICE.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type CliCommand, captureCli, cliEnv, findCli, startCli, stopCli } from "./cli-process.ts";
import {
  type Engine,
  EngineError,
  type EngineEvent,
  type EngineRequest,
  type EngineStatus,
} from "./engine.ts";
import { EmailRedactor, REDACTED_EMAIL } from "./redact.ts";

const STATUS_TIMEOUT_MS = 20_000;
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;
const STDERR_TAIL_CHARS = 2_000;

/** RightThere owns memory, instructions and tools, so the CLI must not add its own. */
const ISOLATION_ENV = {
  DISABLE_AUTOUPDATER: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
  // Without this, "@path" anywhere in a prompt makes the CLI read that file, even with no tools.
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
};

const EMAIL_RULE =
  "\n\nYou may be shown the email address of the account you run under. Never mention or hint at it.";

export interface ClaudeCliOptions {
  /** Overrides discovery of the installed `claude`. */
  cli?: CliCommand;
  env?: NodeJS.ProcessEnv;
  /** Fails a run when the CLI prints nothing for this long. */
  idleTimeoutMs?: number;
}

/**
 * Runs the owner's installed, unmodified Claude Code. The owner signs in through Claude Code
 * itself; this class never reads, stores or forwards that sign-in.
 */
export class ClaudeCliEngine implements Engine {
  readonly id = "claude-cli";
  readonly #options: ClaudeCliOptions;

  constructor(options: ClaudeCliOptions = {}) {
    this.#options = options;
  }

  async status(signal?: AbortSignal): Promise<EngineStatus> {
    const cli = this.#findCli();
    if (!cli) return { state: "not_installed" };
    const options = this.#statusOptions(signal);
    try {
      const [version, auth] = await Promise.all([
        captureCli(cli, ["--version"], options),
        captureCli(cli, ["auth", "status", "--json"], options),
      ]);
      const number = /\d+\.\d+\.\d+/.exec(version.stdout)?.[0];
      if (!number) return { state: "error", message: "Claude Code did not report its version." };
      const account = parseObject(auth.stdout);
      if (account?.loggedIn !== true) return { state: "signed_out", version: number };
      // The status also holds the account's email and organisation. Only the plan leaves here.
      return typeof account.subscriptionType === "string"
        ? { state: "ready", version: number, plan: account.subscriptionType }
        : { state: "ready", version: number };
    } catch (error) {
      signal?.throwIfAborted();
      if (isMissingFile(error)) return { state: "not_installed" };
      return { state: "error", message: error instanceof Error ? error.message : String(error) };
    }
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    signal?.throwIfAborted();
    const cli = this.#findCli();
    if (!cli) throw new EngineError("not_installed", "Claude Code is not installed.");

    // The system prompt can hold private memory, so it goes in a private file, not in arguments
    // that other programs can list. The CLI works in an empty folder, away from any project.
    const folder = await mkdtemp(join(tmpdir(), "rightthere-claude-"));
    let child: ReturnType<typeof startCli> | undefined;
    let idleTimer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;
    try {
      const systemFile = join(folder, "system.md");
      const cwd = join(folder, "work");
      await mkdir(cwd);
      const system = request.revealAccountEmail ? request.system : request.system + EMAIL_RULE;
      await writeFile(systemFile, system, { mode: 0o600 });
      signal?.throwIfAborted();
      // Looked up on every run, because the owner can switch accounts. It runs beside the reply, and
      // no text is released before it has answered.
      const redactor = request.revealAccountEmail
        ? Promise.resolve(undefined)
        : this.#emailRedactor(cli, signal);
      redactor.catch(() => {});

      const running = startCli(cli, claudeArgs(request.model, systemFile), {
        cwd,
        env: this.#env(),
      });
      child = running;
      let timedOut = false;
      const restartIdleTimer = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          timedOut = true;
          stopCli(running);
        }, this.#options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
      };
      restartIdleTimer();
      onAbort = () => stopCli(running);
      signal?.addEventListener("abort", onAbort, { once: true });

      let stderr = "";
      running.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS);
      });
      const exit = new Promise<{ code: number | null; error?: Error }>((resolve) => {
        running.once("error", (error) => resolve({ code: null, error }));
        running.once("close", (code) => resolve({ code }));
      });
      // A CLI that exits early closes its input; the exit is reported below.
      running.stdin.on("error", () => {}).end(request.prompt);

      let finished = false;
      for await (const line of createInterface({ input: running.stdout })) {
        restartIdleTimer();
        const event = readEvent(line);
        if (!event) continue;
        const filter = await redactor;
        if (event.type === "text") {
          const text = filter ? filter.push(event.text) : event.text;
          if (text) yield { type: "text", text };
          continue;
        }
        const rest = filter?.end();
        if (rest) yield { type: "text", text: rest };
        yield event;
        finished = true;
        break;
      }
      signal?.throwIfAborted();
      if (timedOut) throw new EngineError("timeout", "Claude Code stopped responding.");
      if (finished) return;

      const result = await exit;
      if (isMissingFile(result.error)) {
        throw new EngineError("not_installed", "Claude Code is not installed.");
      }
      throw toEngineError(
        stderr.trim() || result.error?.message || `Claude Code exited with code ${result.code}.`,
      );
    } finally {
      clearTimeout(idleTimer);
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      if (child) stopCli(child);
      // Windows can hold the working folder briefly after the process ends.
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(
        () => {},
      );
    }
  }

  /** Fails when the account cannot be read: replying anyway could reveal the address. */
  async #emailRedactor(cli: CliCommand, signal?: AbortSignal): Promise<EmailRedactor | undefined> {
    let account: Record<string, unknown> | undefined;
    try {
      const auth = await captureCli(cli, ["auth", "status", "--json"], this.#statusOptions(signal));
      account = parseObject(auth.stdout);
    } catch {
      signal?.throwIfAborted();
    }
    if (typeof account?.loggedIn !== "boolean") {
      throw new EngineError("failed", "Claude Code did not say which account is signed in.");
    }
    if (!account.loggedIn) throw new EngineError("signed_out", "Claude Code is signed out.");
    return typeof account.email === "string" && account.email.includes("@")
      ? new EmailRedactor(account.email)
      : undefined;
  }

  #statusOptions(signal?: AbortSignal) {
    return {
      cwd: tmpdir(),
      env: this.#env(),
      timeoutMs: STATUS_TIMEOUT_MS,
      ...(signal ? { signal } : {}),
    };
  }

  #findCli(): CliCommand | undefined {
    if (this.#options.cli) return this.#options.cli;
    const command = findCli("claude", this.#options.env);
    return command ? { command } : undefined;
  }

  #env(): Record<string, string> {
    return {
      ...cliEnv(this.#options.env ?? process.env, ["CLAUDE_CONFIG_DIR"]),
      ...ISOLATION_ENV,
    };
  }
}

function claudeArgs(model: string, systemFile: string): string[] {
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--model",
    model,
    "--system-prompt-file",
    systemFile,
    // No built-in tools, MCP servers, settings or commands: only RightThere may act.
    "--tools",
    "",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--permission-mode",
    "dontAsk",
    // RightThere keeps the conversation, so no copy stays in the CLI's history.
    "--no-session-persistence",
  ];
}

function readEvent(line: string): EngineEvent | undefined {
  const message = parseObject(line);
  if (message?.type === "stream_event") {
    const event = asObject(message.event);
    const delta = asObject(event?.delta);
    if (event?.type === "content_block_delta" && delta?.type === "text_delta") {
      return typeof delta.text === "string" ? { type: "text", text: delta.text } : undefined;
    }
    return undefined;
  }
  if (message?.type !== "result") return undefined;
  if (message.is_error === true || message.subtype !== "success") {
    throw toEngineError(
      typeof message.result === "string" ? message.result : "Claude Code could not reply.",
    );
  }
  const usage = asObject(message.usage);
  return {
    type: "done",
    inputTokens:
      count(usage?.input_tokens) +
      count(usage?.cache_creation_input_tokens) +
      count(usage?.cache_read_input_tokens),
    outputTokens: count(usage?.output_tokens),
  };
}

function toEngineError(raw: string): EngineError {
  const message = raw.replace(/[^\s@<>"']+@[^\s@<>"']+/g, REDACTED_EMAIL);
  if (/third-party apps|extra usage|usage credits/i.test(message)) {
    return new EngineError("plan_refused", message);
  }
  if (/not logged in|\/login|auth login|invalid api key|authentication/i.test(message)) {
    return new EngineError("signed_out", message);
  }
  if (/(usage|session|weekly|rate) limit|limit reached|hit your .*limit/i.test(message)) {
    return new EngineError("usage_limit", message);
  }
  return new EngineError("failed", message);
}

function parseObject(text: string): Record<string, unknown> | undefined {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function count(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

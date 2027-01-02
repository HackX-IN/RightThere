import { readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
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
  isEffort,
  type ModelInfo,
  newest,
  PDF_TYPE,
  type ToolResult,
  type Tools,
} from "./engine.ts";
import { dataUrl } from "./files.ts";
import {
  asObject,
  count,
  isMissingFile,
  PARAGRAPH,
  parseObject,
  TOOL_FAILED,
  withoutEmails,
} from "./parse.ts";
import { EmailRedactor, withoutAccount } from "./redact.ts";

const CALL_TIMEOUT_MS = 20_000;
const MAX_MODEL_PAGES = 10;
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;

/** Everything that lets the model act by itself or that loads the owner's own setup. */
const FEATURES_OFF = [
  "shell_tool",
  "unified_exec",
  "view_image",
  "apps",
  "plugins",
  "remote_plugin",
  "hooks",
  "multi_agent",
  "browser_use",
  "browser_use_external",
  "computer_use",
  "in_app_browser",
  "image_generation",
  "goals",
  "sleep_tool",
  "tool_suggest",
  "daemon_auto_start",
];

type Json = Record<string, unknown>;

export interface CodexCliOptions {
  /** Overrides discovery of the installed `codex`. */
  cli?: CliCommand;
  env?: NodeJS.ProcessEnv;
  /** Fails a run when Codex says nothing for this long. */
  idleTimeoutMs?: number;
}

/**
 * Runs the owner's installed, unmodified Codex through `codex app-server`, which OpenAI documents
 * for building clients. The owner signs in through Codex itself.
 */
export class CodexCliEngine implements Engine {
  readonly id = "codex-cli";
  readonly #options: CodexCliOptions;

  constructor(options: CodexCliOptions = {}) {
    this.#options = options;
  }

  async status(signal?: AbortSignal): Promise<EngineStatus> {
    const cli = this.#findCli();
    if (!cli) return { state: "not_installed" };
    try {
      const { stdout } = await captureCli(cli, ["--version"], {
        cwd: tmpdir(),
        env: this.#env(),
        timeoutMs: CALL_TIMEOUT_MS,
        ...(signal && { signal }),
      });
      const version = /\d+\.\d+\.\d+/.exec(stdout)?.[0];
      if (!version) return { state: "error", message: "Codex did not report its version." };
      const account = await this.#connect(cli, signal, (codex) => codex.account());
      if (!account) return { state: "signed_out", version };
      // The account also holds an email and a workspace. Only the plan leaves here.
      return typeof account.planType === "string"
        ? { state: "ready", version, plan: account.planType }
        : { state: "ready", version };
    } catch (error) {
      signal?.throwIfAborted();
      if (isMissingFile(error)) return { state: "not_installed" };
      return { state: "error", message: toEngineError(error).message };
    }
  }

  /** OpenAI's quick and cheap family. */
  forMeetings(models: ModelInfo[]): string | undefined {
    return newest(models, /^gpt-(\d+(?:\.\d+)?)-luna$/);
  }

  async models(signal?: AbortSignal): Promise<ModelInfo[]> {
    const cli = this.#findCli();
    if (!cli) return [];
    const data = await this.#connect(cli, signal, async (codex) => {
      const found: unknown[] = [];
      let cursor: string | undefined;
      // A plan with many models gets them a page at a time.
      for (let page = 0; page < MAX_MODEL_PAGES; page++) {
        const answer = await codex.call("model/list", cursor ? { cursor } : {});
        if (Array.isArray(answer.data)) found.push(...answer.data);
        if (typeof answer.nextCursor !== "string" || !answer.nextCursor) break;
        cursor = answer.nextCursor;
      }
      return found;
    });
    const known = data.flatMap((item) => {
      const model = asObject(item);
      return model && typeof model.model === "string" && model.hidden !== true ? [model] : [];
    });
    known.sort((a, b) => Number(b.isDefault === true) - Number(a.isDefault === true));
    return known.map(({ model, displayName, supportedReasoningEfforts, inputModalities }) => {
      const efforts = Array.isArray(supportedReasoningEfforts)
        ? supportedReasoningEfforts.map((one) => asObject(one)?.reasoningEffort).filter(isEffort)
        : [];
      return {
        id: String(model),
        label: typeof displayName === "string" ? displayName : String(model),
        ...(efforts.length > 0 && { efforts }),
        // An older Codex does not list them. None of them is a PDF.
        ...(Array.isArray(inputModalities) && {
          accepts: inputModalities.includes("image") ? ["image" as const] : [],
        }),
      };
    });
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    signal?.throwIfAborted();
    const cli = this.#findCli();
    if (!cli) throw new EngineError("not_installed", "Codex is not installed.");
    if (request.files?.some(({ type }) => type === PDF_TYPE)) {
      throw new EngineError("failed", "Codex cannot read PDFs. Pick another model for this.", true);
    }
    const codex = await AppServer.open(cli, this.#env(), signal);
    try {
      const account = await codex.account();
      if (!account) throw new EngineError("signed_out", "Codex is signed out.");
      const redactor =
        !request.revealAccountEmail && typeof account.email === "string"
          ? new EmailRedactor(account.email)
          : undefined;

      const tools = request.tools;
      if (tools?.specs.length) {
        codex.answer = (name, input) =>
          tools.call(name, redactor ? withoutAccount(input, redactor, request) : input);
      }

      const started = await codex.call("thread/start", {
        cwd: codex.cwd,
        model: request.model,
        // Codex keeps no copy. The sandbox and "never" stay on even though its own tools are off.
        ephemeral: true,
        sandbox: "read-only",
        approvalPolicy: "never",
        baseInstructions: request.system,
        ...(tools?.specs.length && {
          dynamicTools: tools.specs.map(({ passing: _, ...spec }) => ({
            type: "function",
            ...spec,
          })),
        }),
      });
      const threadId = asObject(started.thread)?.id;
      // Inside the message and not as a path, so that no image is written to the disk.
      const images = (request.files ?? []).map((file) => ({ type: "image", url: dataUrl(file) }));
      await codex.call("turn/start", {
        threadId,
        input: [...images, { type: "text", text: request.prompt, text_elements: [] }],
        ...(isEffort(request.effort) && { effort: request.effort }),
      });

      let usage: Json | undefined;
      let failure: unknown;
      let item: unknown;
      const idleMs = this.#options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
      for (;;) {
        const { method, params } = await codex.next(idleMs);
        if (method === "item/agentMessage/delta" && typeof params?.delta === "string") {
          const added = item && item !== params.itemId ? PARAGRAPH + params.delta : params.delta;
          item = params.itemId;
          const text = redactor ? redactor.push(added) : added;
          if (text) yield { type: "text", text };
        } else if (method === "thread/tokenUsage/updated") {
          usage = asObject(asObject(params?.tokenUsage)?.total);
        } else if (method === "error" && params?.willRetry !== true) {
          failure = params?.error;
        } else if (method === "turn/completed") {
          const turn = asObject(params?.turn);
          if (turn?.status !== "completed") throw toEngineError(turn?.error ?? failure);
          const rest = redactor?.end();
          if (rest) yield { type: "text", text: rest };
          yield {
            type: "done",
            inputTokens: count(usage?.inputTokens),
            outputTokens: count(usage?.outputTokens),
          };
          return;
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      throw isMissingFile(error)
        ? new EngineError("not_installed", "Codex is not installed.")
        : toEngineError(error);
    } finally {
      await codex.close();
    }
  }

  async #connect<T>(
    cli: CliCommand,
    signal: AbortSignal | undefined,
    use: (codex: AppServer) => Promise<T>,
  ): Promise<T> {
    const codex = await AppServer.open(cli, this.#env(), signal);
    try {
      return await use(codex);
    } finally {
      await codex.close();
    }
  }

  #findCli(): CliCommand | undefined {
    if (this.#options.cli) return this.#options.cli;
    const command = findCli("codex", this.#options.env) ?? findWinGetCodex(this.#options.env);
    return command ? { command } : undefined;
  }

  #env(): Record<string, string> {
    return cliEnv(this.#options.env ?? process.env, ["CODEX_HOME"]);
  }
}

/** One `codex app-server` process, spoken to with JSON-RPC, one message on each line. */
/**
 * Codex would start the tool servers of the owner's own setup, and their calls would never pass our
 * approval gate. Each one is turned off by name: emptying the list does not work. When they cannot
 * be told, Codex is not started.
 */
async function ownServersOff(
  cli: CliCommand,
  cwd: string,
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<string[]> {
  const listed = await captureCli(cli, ["mcp", "list", "--json"], {
    cwd,
    env,
    timeoutMs: CALL_TIMEOUT_MS,
    ...(signal && { signal }),
  });
  let servers: unknown;
  try {
    servers = listed.code === 0 ? JSON.parse(listed.stdout) : undefined;
  } catch {
    servers = undefined;
  }
  const names = Array.isArray(servers) ? servers.map((one) => asObject(one)?.name) : undefined;
  if (!names?.every((name) => typeof name === "string" && /^[\w-]+$/.test(name))) {
    throw new EngineError(
      "failed",
      "Codex has tool servers of its own that RightThere cannot turn off, so it was not started. Update Codex, or check the server names in its settings.",
      true,
    );
  }
  return names.flatMap((name) => ["-c", `mcp_servers.${String(name)}.enabled=false`]);
}

class AppServer {
  readonly cwd: string;
  readonly #child: ReturnType<typeof startCli>;
  readonly #waiting = new Map<unknown, (message: Json) => void>();
  readonly #queue: Json[] = [];
  #wake: (() => void) | undefined;
  #ended: Error | undefined;
  #nextId = 1;
  readonly #removeAbort: () => void;
  #calls = 0;
  /** Set only when the run has tools. Everything else that Codex asks for is refused. */
  answer: Tools["call"] | undefined;

  private constructor(cwd: string, child: ReturnType<typeof startCli>, signal?: AbortSignal) {
    this.cwd = cwd;
    this.#child = child;
    child.stderr.resume();
    child.stdin.on("error", () => {});
    child.once("error", (error) => this.#end(error));
    child.once("close", () => this.#end(new Error("Codex closed unexpectedly.")));
    createInterface({ input: child.stdout }).on("line", (line) => this.#receive(line));
    const onAbort = () => {
      this.#end(signal?.reason instanceof Error ? signal.reason : new Error("Stopped."));
      void stopCli(child);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    this.#removeAbort = () => signal?.removeEventListener("abort", onAbort);
  }

  static async open(
    cli: CliCommand,
    env: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<AppServer> {
    // An empty folder, away from any project and its instructions.
    const cwd = await mkdtemp(join(tmpdir(), "rightthere-codex-"));
    const args = ["app-server", ...FEATURES_OFF.flatMap((feature) => ["--disable", feature])];
    args.push(...(await ownServersOff(cli, cwd, env, signal)));
    const server = new AppServer(cwd, startCli(cli, args, { cwd, env }), signal);
    try {
      signal?.throwIfAborted();
      await server.call("initialize", {
        clientInfo: { name: "rightthere", title: "RightThere", version: "0.0.0" },
        // The tools a client offers are still marked experimental.
        capabilities: { experimentalApi: true, requestAttestation: false },
      });
      server.#send({ method: "initialized" });
      return server;
    } catch (error) {
      await server.close();
      throw error;
    }
  }

  async account(): Promise<Json | undefined> {
    return asObject((await this.call("account/read", { refreshToken: false })).account);
  }

  async call(method: string, params: Json): Promise<Json> {
    if (this.#ended) throw this.#ended;
    const id = this.#nextId++;
    const reply = await new Promise<Json>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new EngineError("timeout", "Codex did not answer in time."));
      }, CALL_TIMEOUT_MS);
      this.#waiting.set(id, (message) => {
        clearTimeout(timer);
        if (this.#ended) reject(this.#ended);
        else resolve(message);
      });
      this.#send({ id, method, params });
    });
    if (reply.error) throw toEngineError(reply.error);
    return asObject(reply.result) ?? {};
  }

  /** The next notification. */
  async next(timeoutMs: number): Promise<{ method: unknown; params: Json | undefined }> {
    while (this.#queue.length === 0 && !this.#ended) {
      let timer: NodeJS.Timeout | undefined;
      const late = await new Promise<boolean>((resolve) => {
        this.#wake = () => resolve(false);
        timer = setTimeout(() => resolve(true), timeoutMs);
      });
      clearTimeout(timer);
      this.#wake = undefined;
      // Codex is quiet while it waits for one of our tools.
      if (late && this.#calls === 0) break;
    }
    const message = this.#queue.shift();
    if (message) return { method: message.method, params: asObject(message.params) };
    throw this.#ended ?? new EngineError("timeout", "Codex stopped responding.");
  }

  async close(): Promise<void> {
    this.#removeAbort();
    await stopCli(this.#child);
    // Windows can hold the working folder briefly after the process ends.
    await rm(this.cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(
      () => {},
    );
  }

  #receive(line: string): void {
    const message = parseObject(line);
    if (!message) return;
    if (typeof message.method === "string" && message.id !== undefined) {
      void this.#answer(message);
    } else if (message.id !== undefined) {
      this.#waiting.get(message.id)?.(message);
      this.#waiting.delete(message.id);
    } else {
      this.#queue.push(message);
      this.#wake?.();
    }
  }

  async #answer({ id, method, params }: Json): Promise<void> {
    const { tool, arguments: input } = asObject(params) ?? {};
    if (method !== "item/tool/call" || !this.answer || typeof tool !== "string") {
      // Codex asks for permission here. Nothing of its own may ever act.
      this.#send({ id, error: { code: -32601, message: "Not supported." } });
      return;
    }
    this.#calls++;
    const {
      text,
      isError,
      images = [],
    } = await Promise.resolve()
      .then(() => this.answer?.(tool, input) ?? TOOL_FAILED)
      .catch((): ToolResult => TOOL_FAILED);
    this.#calls--;
    this.#wake?.();
    this.#send({
      id,
      result: {
        contentItems: [
          { type: "inputText", text },
          ...images.map((image) => ({ type: "inputImage", imageUrl: dataUrl(image) })),
        ],
        success: !isError,
      },
    });
  }

  #send(message: Json): void {
    this.#child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #end(error: Error): void {
    this.#ended ??= error;
    for (const settle of this.#waiting.values()) settle({});
    this.#waiting.clear();
    this.#wake?.();
  }
}

/** WinGet does not always put Codex on the PATH, and names the program after its platform. */
function findWinGetCodex(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (process.platform !== "win32" || !env.LOCALAPPDATA) return undefined;
  const packages = join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
  const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
  try {
    const folder = readdirSync(packages).find((name) => name.startsWith("OpenAI.Codex_"));
    return folder && join(packages, folder, `codex-${arch}-pc-windows-msvc.exe`);
  } catch {
    return undefined;
  }
}

const LIMITS = ["usageLimitExceeded", "rateLimitExceeded", "sessionBudgetExceeded"];

function toEngineError(error: unknown): EngineError {
  if (error instanceof EngineError) return error;
  const raw = asObject(error);
  const text = error instanceof Error ? error.message : raw?.message;
  const message = withoutEmails(typeof text === "string" && text ? text : "Codex could not reply.");
  const kind = raw?.codexErrorInfo;
  if (typeof kind === "string") {
    if (LIMITS.includes(kind) || kind.endsWith("SpendLimitExceeded")) {
      return new EngineError("usage_limit", message);
    }
    if (kind === "unauthorized") return new EngineError("signed_out", message);
  }
  return new EngineError("failed", message);
}

import Anthropic from "@anthropic-ai/sdk";
import { runCalls } from "./calls.ts";
import {
  type Accepts,
  type Engine,
  EngineError,
  type EngineEvent,
  type EngineRequest,
  type EngineStatus,
  type ModelInfo,
  type ToolSpec,
} from "./engine.ts";
import { base64, claudeContent } from "./files.ts";
import { httpError } from "./openai-api.ts";
import { CUT_OFF, MAX_ROUNDS, NO_ANSWER, PARAGRAPH } from "./parse.ts";

const CHECK_TIMEOUT_MS = 15_000;
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;
/** Every model that is still served allows this much. */
const MAX_TOKENS = 32_000;

export interface AnthropicApiOptions {
  key: () => string | undefined;
  idleTimeoutMs?: number;
  fetch?: typeof fetch;
}

/** Claude with the owner's own API key, billed by Anthropic. */
export class AnthropicApiEngine implements Engine {
  readonly id = "anthropic-api";
  readonly #options: AnthropicApiOptions;

  constructor(options: AnthropicApiOptions) {
    this.#options = options;
  }

  async status(signal?: AbortSignal): Promise<EngineStatus> {
    if (!this.#options.key()) return { state: "signed_out" };
    try {
      await this.models(signal);
      return { state: "ready" };
    } catch (error) {
      signal?.throwIfAborted();
      const { code, message } = toEngineError(error);
      return code === "signed_out" ? { state: "signed_out" } : { state: "error", message };
    }
  }

  async models(signal?: AbortSignal): Promise<ModelInfo[]> {
    const options = { timeout: CHECK_TIMEOUT_MS, ...(signal && { signal }) };
    const { data } = await this.#client().models.list({ limit: 100 }, options);
    return data.map(({ id, display_name, capabilities }) => ({
      id,
      label: display_name,
      accepts: accepted(capabilities),
    }));
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    signal?.throwIfAborted();
    const idle = new AbortController();
    const idleMs = this.#options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    let timer: NodeJS.Timeout | undefined;
    const restartTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), idleMs);
    };
    const tools = request.tools?.specs.length ? request.tools : undefined;
    const files = request.files?.length ? request.files : undefined;
    const messages: Anthropic.MessageParam[] = [
      { role: "user", content: files ? claudeContent(files, request.prompt) : request.prompt },
    ];
    const letGo = tools && lettingGo(tools.specs);
    let withFiles = files !== undefined;
    const total = { inputTokens: 0, outputTokens: 0 };
    let wrote = false;
    try {
      const client = this.#client();
      for (let round = 0; round < MAX_ROUNDS; round++) {
        restartTimer();
        const body = {
          model: request.model,
          max_tokens: MAX_TOKENS,
          // The tools and the instructions are the same for the next reply too, so they are kept apart
          // from what changes. Anthropic ignores the mark when they are too short to keep.
          ...(request.system && {
            system: [
              {
                type: "text" as const,
                text: request.system,
                cache_control: { type: "ephemeral" as const },
              },
            ],
          }),
          messages,
          // Later rounds send the same start again, which the cache makes cheap.
          ...(tools && {
            cache_control: { type: "ephemeral" as const },
            tools: tools.specs.map(({ name, description, inputSchema }) => ({
              name,
              description,
              input_schema: { ...inputSchema, type: "object" as const },
            })),
          }),
          ...(letGo && { context_management: letGo }),
        };
        const stream = client.messages.stream(body, {
          signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
          ...(letGo && { headers: { "anthropic-beta": "context-management-2025-06-27" } }),
        });
        for await (const event of stream) {
          restartTimer();
          if (event.type === "content_block_start" && event.content_block.type === "text") {
            if (wrote) yield { type: "text", text: PARAGRAPH };
          }
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            wrote = true;
            yield { type: "text", text: event.delta.text };
          }
        }
        const { content, usage, stop_reason } = await stream.finalMessage();
        if (stop_reason === "refusal") {
          throw new EngineError("failed", "Claude declined to answer this.", true);
        }
        total.inputTokens +=
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0);
        total.outputTokens += usage.output_tokens;
        // Only this reason says that the arguments are complete.
        if (!tools || stop_reason !== "tool_use") {
          if (stop_reason === "max_tokens" || stop_reason === "model_context_window_exceeded") {
            yield { type: "text", text: (wrote ? PARAGRAPH : "") + CUT_OFF };
          }
          yield { type: "done", ...total };
          return;
        }
        clearTimeout(timer);
        const results: Anthropic.ToolResultBlockParam[] = [];
        const blocks = content.filter((block) => block.type === "tool_use");
        const answers = await runCalls(tools, blocks, signal);
        for (const [at, { text, isError = false, images = [] }] of answers.entries()) {
          withFiles ||= images.length > 0;
          results.push({
            type: "tool_result",
            tool_use_id: blocks[at]?.id ?? "",
            // Never taken out again in a later round: the newer models tie their thinking to the exact
            // messages before it and refuse a changed history.
            content: images.length
              ? [
                  { type: "text", text },
                  ...images.map((image) => ({
                    type: "image" as const,
                    source: {
                      type: "base64" as const,
                      media_type: image.type,
                      data: base64(image),
                    },
                  })),
                ]
              : text,
            is_error: isError,
          });
        }
        messages.push({ role: "assistant", content }, { role: "user", content: results });
      }
      throw new EngineError("failed", NO_ANSWER, true);
    } catch (error) {
      signal?.throwIfAborted();
      if (idle.signal.aborted) throw new EngineError("timeout", "Anthropic stopped responding.");
      throw toEngineError(error, withFiles);
    } finally {
      clearTimeout(timer);
    }
  }

  #client(): Anthropic {
    const key = this.#options.key();
    if (!key) throw new EngineError("signed_out", "There is no Anthropic key yet.");
    return new Anthropic({
      apiKey: key,
      // Set here so nothing in the environment can send the key or the chat somewhere else.
      authToken: null,
      baseURL: "https://api.anthropic.com",
      logLevel: "off",
      ...(this.#options.fetch && { fetch: this.#options.fetch }),
    });
  }
}

/** So many results of tools like a screenshot stay in the model's context. */
const KEPT_PASSING = 3;

/**
 * Asks Anthropic to leave older pictures out. We must not do it ourselves: the newer models refuse a
 * history that was changed on the way.
 */
function lettingGo(specs: ToolSpec[]) {
  if (!specs.some(({ passing }) => passing)) return undefined;
  const count = { type: "tool_uses" as const, value: KEPT_PASSING };
  const others = specs.filter(({ passing }) => !passing).map(({ name }) => name);
  return {
    edits: [
      {
        type: "clear_tool_uses_20250919" as const,
        ...{ trigger: count, keep: count, exclude_tools: others },
      },
    ],
  };
}

/** Every Claude model that is still served takes both, so a missing answer means yes. */
function accepted(capabilities: Anthropic.ModelInfo["capabilities"] | undefined): Accepts[] {
  const accepts: Accepts[] = [];
  if (capabilities?.image_input?.supported !== false) accepts.push("image");
  if (capabilities?.pdf_input?.supported !== false) accepts.push("pdf");
  return accepts;
}

function toEngineError(error: unknown, withFiles = false): EngineError {
  if (error instanceof EngineError) return error;
  if (error instanceof Anthropic.APIConnectionError) {
    return new EngineError("failed", "Anthropic could not be reached.", true);
  }
  if (error instanceof Anthropic.APIError) return httpError(error.status, withFiles);
  return new EngineError("failed", "Anthropic could not reply.");
}

import Anthropic from "@anthropic-ai/sdk";
import {
  type Engine,
  EngineError,
  type EngineEvent,
  type EngineRequest,
  type EngineStatus,
  type ModelInfo,
} from "./engine.ts";
import { httpError } from "./openai-api.ts";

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
    return data.map(({ id, display_name }) => ({ id, label: display_name }));
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    signal?.throwIfAborted();
    const idle = new AbortController();
    const idleMs = this.#options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    let timer = setTimeout(() => idle.abort(), idleMs);
    try {
      const stream = this.#client().messages.stream(
        {
          model: request.model,
          max_tokens: MAX_TOKENS,
          system: request.system,
          messages: [{ role: "user", content: request.prompt }],
        },
        { signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal },
      );
      for await (const event of stream) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), idleMs);
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          yield { type: "text", text: event.delta.text };
        }
      }
      const { usage, stop_reason } = await stream.finalMessage();
      if (stop_reason === "refusal") {
        throw new EngineError("failed", "Claude declined to answer this.");
      }
      yield {
        type: "done",
        inputTokens:
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0),
        outputTokens: usage.output_tokens,
      };
    } catch (error) {
      signal?.throwIfAborted();
      if (idle.signal.aborted) throw new EngineError("timeout", "Anthropic stopped responding.");
      throw toEngineError(error);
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

function toEngineError(error: unknown): EngineError {
  if (error instanceof EngineError) return error;
  if (error instanceof Anthropic.APIConnectionError) {
    return new EngineError("failed", "Anthropic could not be reached.");
  }
  if (error instanceof Anthropic.APIError) return httpError(error.status);
  return new EngineError("failed", "Anthropic could not reply.");
}

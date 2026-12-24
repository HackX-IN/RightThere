import {
  type Engine,
  EngineError,
  type EngineEvent,
  type EngineRequest,
  type EngineStatus,
  type ModelInfo,
} from "./engine.ts";
import { asObject, count, parseObject } from "./parse.ts";

const CHECK_TIMEOUT_MS = 15_000;
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;
const MAX_LINE_CHARS = 1_000_000;

export interface OpenAiApiOptions {
  id: string;
  /** Read again for every request, so a change by the owner counts at once. */
  baseUrl: () => string | undefined;
  key: () => string | undefined;
  /** False for a server on the owner's own network. */
  needsKey: boolean;
  /** A free address that fails when the key is wrong. Not every provider checks it for `/models`. */
  checkPath?: string;
  idleTimeoutMs?: number;
  fetch?: typeof fetch;
}

/** Any provider with OpenAI's chat completions API: OpenAI, Gemini, OpenRouter or a local server. */
export class OpenAiApiEngine implements Engine {
  readonly id: string;
  readonly #options: OpenAiApiOptions;

  constructor(options: OpenAiApiOptions) {
    this.id = options.id;
    this.#options = options;
  }

  async status(signal?: AbortSignal): Promise<EngineStatus> {
    const { baseUrl, key, needsKey, checkPath = "/models" } = this.#options;
    if (!baseUrl() || (needsKey && !key())) return { state: "signed_out" };
    try {
      const response = await this.#request(checkPath, checkSignal(signal));
      await response.body?.cancel();
      return { state: "ready" };
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof EngineError && error.code === "signed_out")
        return { state: "signed_out" };
      return {
        state: "error",
        message: error instanceof EngineError ? error.message : "The provider did not answer.",
      };
    }
  }

  async models(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await this.#request("/models", checkSignal(signal));
    const { data } = asObject(await response.json()) ?? {};
    if (!Array.isArray(data)) return [];
    return data
      .flatMap((item) => {
        const { id, name } = asObject(item) ?? {};
        if (typeof id !== "string") return [];
        const short = id.replace(/^models\//, "");
        return [{ id: short, label: typeof name === "string" ? name : short }];
      })
      .filter(({ id }) => !NOT_CHAT.test(id))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    signal?.throwIfAborted();
    const idle = new AbortController();
    const idleMs = this.#options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    let timer = setTimeout(() => idle.abort(), idleMs);
    try {
      const response = await this.#request(
        "/chat/completions",
        signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
        {
          model: request.model,
          stream: true,
          stream_options: { include_usage: true },
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
        },
      );
      let usage: Record<string, unknown> | undefined;
      let finished = false;
      for await (const data of serverEvents(response)) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), idleMs);
        if (data === "[DONE]") {
          finished = true;
          break;
        }
        const chunk = parseObject(data);
        if (chunk?.error) throw new EngineError("failed", "The provider stopped with an error.");
        usage = asObject(chunk?.usage) ?? usage;
        const choice = asObject(Array.isArray(chunk?.choices) ? chunk.choices[0] : undefined);
        const text = asObject(choice?.delta)?.content;
        if (typeof text === "string" && text) yield { type: "text", text };
        if (typeof choice?.finish_reason === "string") finished = true;
      }
      // A connection that closes early must not look like a complete answer.
      if (!finished) throw new EngineError("failed", "The reply was cut off.");
      yield {
        type: "done",
        inputTokens: count(usage?.prompt_tokens),
        outputTokens: count(usage?.completion_tokens),
      };
    } catch (error) {
      signal?.throwIfAborted();
      if (idle.signal.aborted) throw new EngineError("timeout", "The provider stopped responding.");
      if (error instanceof EngineError) throw error;
      throw new EngineError("failed", "The provider could not be reached.");
    } finally {
      clearTimeout(timer);
    }
  }

  async #request(path: string, signal: AbortSignal, body?: object): Promise<Response> {
    const { baseUrl, key, needsKey, fetch: send = fetch } = this.#options;
    const base = baseUrl();
    const secret = key();
    if (!base) throw new EngineError("signed_out", "This provider has no address yet.");
    if (needsKey && !secret) throw new EngineError("signed_out", "This provider has no key yet.");
    const response = await send(base.replace(/\/+$/, "") + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(secret && { authorization: `Bearer ${secret}` }),
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
      // A redirect could carry the key and the chat to somewhere else.
      redirect: "error",
      signal,
    });
    if (response.ok) return response;
    await response.body?.cancel();
    // Gemini answers 400 to a wrong key, and these plain reads have nothing else to get wrong.
    throw httpError(!body && response.status === 400 ? 401 : response.status);
  }
}

const NOT_CHAT =
  /embed|tts|whisper|dall-e|image|imagen|veo|sora|audio|realtime|moderation|transcribe|davinci|babbage|aqa/i;

/** The provider's own text can repeat part of the key, so it is never passed on. */
export function httpError(status: number | undefined): EngineError {
  if (status === 401 || status === 403) {
    return new EngineError("signed_out", "The provider refused the key.");
  }
  if (status === 402 || status === 429) {
    return new EngineError("usage_limit", "The provider's limit or credit is used up for now.");
  }
  if (status === 404) return new EngineError("failed", "The provider does not know this model.");
  return new EngineError("failed", `The provider answered with an error (${status ?? "none"}).`);
}

function checkSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(CHECK_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function* serverEvents(response: Response): AsyncGenerator<string> {
  if (!response.body) return;
  const decoder = new TextDecoder();
  let held = "";
  for await (const bytes of response.body) {
    held += decoder.decode(bytes, { stream: true });
    const lines = held.split(/\r?\n/);
    held = lines.pop() ?? "";
    if (held.length > MAX_LINE_CHARS) throw new EngineError("failed", "The reply made no sense.");
    for (const line of lines) if (line.startsWith("data:")) yield line.slice(5).trim();
  }
  if (held.startsWith("data:")) yield held.slice(5).trim();
}

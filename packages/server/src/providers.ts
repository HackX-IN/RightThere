import { isIP } from "node:net";
import {
  type Accepts,
  AnthropicApiEngine,
  ClaudeCliEngine,
  CodexCliEngine,
  type Engine,
  newest,
  OpenAiApiEngine,
  type OpenAiApiOptions,
} from "@rightthere/llm";
import type { Vault } from "./vault.ts";

/** Providers the owner connects with a key. The values are the names of their vault entries. */
export const KEYS: Record<string, string> = {
  anthropic: "anthropic.api-key",
  openai: "openai.api-key",
  gemini: "gemini.api-key",
  openrouter: "openrouter.api-key",
  local: "local.api-key",
};
export const LOCAL_ADDRESS = "local.address";

/** A bot uses only the provider its owner picked. Nothing here falls back to another one. */
export const GEMINI_NOT_CHAT =
  /(-live(-|$)|translate|deep-research|computer-use|antigravity|robotics|lyria)/i;

export function createEngines(vault: Vault): Record<string, Engine> {
  const key = (provider: string) => () => vault.get(KEYS[provider] ?? "");
  const openAiLike = (id: string, address: string, more: Partial<OpenAiApiOptions>) =>
    new OpenAiApiEngine({
      id,
      baseUrl: () => address,
      key: key(id),
      needsKey: true,
      ...more,
    });
  return {
    claude: new ClaudeCliEngine(),
    codex: new CodexCliEngine(),
    anthropic: new AnthropicApiEngine({ key: key("anthropic") }),
    openai: openAiLike("openai", "https://api.openai.com/v1", { accepts: openAiAccepts }),
    gemini: openAiLike("gemini", "https://generativelanguage.googleapis.com/v1beta/openai", {
      // Its list also holds voice, research and computer-driving models, which cannot chat here.
      notChat: GEMINI_NOT_CHAT,
      // Neither the previews nor Flash-Lite, which is as small as the models that got dates wrong.
      forMeetings: (models) => newest(models, /^gemini-(\d+(?:\.\d+)?)-flash$/),
      // Google documents photos for this address, and nothing about PDFs.
      accepts: (model) => (model.startsWith("gemini-") ? ["image"] : undefined),
    }),
    // OpenRouter lists its models to anyone, so only this address tells whether the key works.
    openrouter: openAiLike("openrouter", "https://openrouter.ai/api/v1", {
      checkPath: "/key",
      accepts: openRouterAccepts,
      efforts: openRouterEfforts,
      // Otherwise OpenRouter may fall back to reading the PDF itself, for a fee on each page.
      pdfOptions: { plugins: [{ id: "file-parser", pdf: { engine: "native" } }] },
    }),
    local: new OpenAiApiEngine({
      id: "local",
      // Checked again here, because the vault screen can also write this entry.
      baseUrl: () => localAddress(vault.get(LOCAL_ADDRESS) ?? ""),
      key: key("local"),
      needsKey: false,
      mayBeOllama: true,
      readsAhead: true,
      accepts: (_model, { capabilities }) =>
        Array.isArray(capabilities)
          ? capabilities.includes("vision")
            ? ["image"]
            : []
          : undefined,
      efforts: ({ capabilities }) =>
        Array.isArray(capabilities) && capabilities.includes("thinking")
          ? OLLAMA_EFFORTS
          : undefined,
      // A home computer can take minutes to load a model or read a long chat.
      idleTimeoutMs: 10 * 60_000,
    }),
  };
}

/**
 * OpenAI's list does not say it, so this follows the model pages. PDFs need a model that sees
 * images. Undefined for a name that is not known here.
 */
export function openAiAccepts(model: string): Accepts[] | undefined {
  if (/^(gpt-3\.5|gpt-4($|-0|-1106)|o1-mini|o1-preview|o3-mini|gpt-6\.2-cyber)/.test(model))
    return [];
  if (/cyber|search|spark/.test(model)) return undefined;
  return /^(gpt-(4o|4\.1|4-turbo|[56])|o1|o3|o4-mini)(?![0-9a-z])/.test(model)
    ? ["image", "pdf"]
    : undefined;
}

/** https://docs.ollama.com/api/openai-compatibility */
const OLLAMA_EFFORTS = ["none", "low", "medium", "high"];

function openRouterEfforts({ reasoning }: Record<string, unknown>): string[] | undefined {
  const efforts = (reasoning as { supported_efforts?: unknown } | null | undefined)
    ?.supported_efforts;
  // The least first, as the other providers list them.
  return Array.isArray(efforts) ? efforts.toReversed() : undefined;
}

function openRouterAccepts(
  _model: string,
  { architecture }: Record<string, unknown>,
): Accepts[] | undefined {
  const inputs = (architecture as { input_modalities?: unknown } | null | undefined)
    ?.input_modalities;
  if (!Array.isArray(inputs)) return undefined;
  const accepts: Accepts[] = [];
  if (inputs.includes("image")) accepts.push("image");
  // "file" means that the model reads it itself, which costs only its tokens.
  if (inputs.includes("file")) accepts.push("pdf");
  return accepts;
}

/**
 * The address of the owner's own model server, or undefined when it is not allowed. Only the owner
 * can set it, so private addresses are fine here; anything a bot or a tool supplies must go through
 * the guarded fetch instead. Chats never cross the internet without encryption.
 */
export function localAddress(text: string): string | undefined {
  if (!URL.canParse(text)) return undefined;
  const url = new URL(text);
  if (url.username || url.password || url.search || url.hash) return undefined;
  const secure = url.protocol === "https:";
  if (!secure && !(url.protocol === "http:" && isPrivateHost(url.hostname))) return undefined;
  return url.href.replace(/\/+$/, "");
}

function isPrivateHost(host: string): boolean {
  if (host === "localhost" || host === "[::1]" || host.endsWith(".local")) return true;
  if (isIP(host) !== 4) return false;
  const [a = 0, b = 0] = host.split(".").map(Number);
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

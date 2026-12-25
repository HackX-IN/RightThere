import { isIP } from "node:net";
import {
  AnthropicApiEngine,
  ClaudeCliEngine,
  CodexCliEngine,
  type Engine,
  OpenAiApiEngine,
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
export function createEngines(vault: Vault): Record<string, Engine> {
  const key = (provider: string) => () => vault.get(KEYS[provider] ?? "");
  const openAiLike = (id: string, address: string, checkPath?: string) =>
    new OpenAiApiEngine({
      id,
      baseUrl: () => address,
      key: key(id),
      needsKey: true,
      ...(checkPath && { checkPath }),
    });
  return {
    claude: new ClaudeCliEngine(),
    codex: new CodexCliEngine(),
    anthropic: new AnthropicApiEngine({ key: key("anthropic") }),
    openai: openAiLike("openai", "https://api.openai.com/v1"),
    gemini: openAiLike("gemini", "https://generativelanguage.googleapis.com/v1beta/openai"),
    // OpenRouter lists its models to anyone, so only this address tells whether the key works.
    openrouter: openAiLike("openrouter", "https://openrouter.ai/api/v1", "/key"),
    local: new OpenAiApiEngine({
      id: "local",
      // Checked again here, because the vault screen can also write this entry.
      baseUrl: () => localAddress(vault.get(LOCAL_ADDRESS) ?? ""),
      key: key("local"),
      needsKey: false,
      // A home computer can take minutes to load a model or read a long chat.
      idleTimeoutMs: 10 * 60_000,
    }),
  };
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

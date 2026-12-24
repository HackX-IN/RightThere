import type { EngineInfo } from "./api.ts";

interface Provider {
  name: string;
  /** Set for the owner's own apps: what to do when it is missing or signed out. */
  cli?: { install: string; signIn: string };
  hint?: string;
}

export const PROVIDERS: Record<string, Provider> = {
  claude: {
    name: "Claude Code",
    cli: {
      install: "Not installed. Get it from code.claude.com, then sign in.",
      signIn: "Installed. Run claude auth login in a terminal to sign in.",
    },
  },
  codex: {
    name: "Codex",
    cli: {
      install: "Not installed. Get it from openai.com/codex, then sign in.",
      signIn: "Installed. Run codex login in a terminal to sign in.",
    },
  },
  anthropic: { name: "Anthropic", hint: "Key from platform.claude.com" },
  openai: { name: "OpenAI", hint: "Key from platform.openai.com" },
  gemini: { name: "Gemini", hint: "Key from aistudio.google.com" },
  openrouter: { name: "OpenRouter", hint: "Key from openrouter.ai" },
  local: { name: "Local model", hint: "Ollama, LM Studio or any OpenAI-style server" },
};

export const providerName = (engine: string) => PROVIDERS[engine]?.name ?? engine;

/** A new bot starts with a plan the owner already pays for before anything billed by use. */
export function startingEngine(engines: EngineInfo[] | undefined): string | undefined {
  return (engines?.find(({ state }) => state === "ready") ?? engines?.[0])?.engine;
}

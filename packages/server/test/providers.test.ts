import { afterEach, expect, test, vi } from "vitest";
import {
  createEngines,
  KEYS,
  LOCAL_ADDRESS,
  localAddress,
  openAiAccepts,
} from "../src/providers.ts";
import type { Vault } from "../src/vault.ts";
import { start } from "./helpers.ts";

const quiet = async function* () {};

afterEach(() => vi.unstubAllGlobals());

test("a local address may be private, but plain http never leaves the owner's network", () => {
  for (const ok of [
    "http://localhost:11434/v1",
    "http://127.0.0.1:1234/v1",
    "http://192.168.1.20:8080/v1",
    "http://studio.local:1234/v1",
    "https://models.example.com/v1",
  ]) {
    expect(localAddress(ok)).toBe(ok);
  }
  for (const bad of [
    "",
    "localhost:11434",
    "http://models.example.com/v1",
    "http://169.254.169.254/latest",
    "http://192.168.1.20.example.com/v1",
    "http://10.example.com/v1",
    "http://user:pass@localhost/v1",
    "file:///etc/passwd",
  ]) {
    expect(localAddress(bad)).toBeUndefined();
  }
});

test("connecting saves the key encrypted, never returns it, and removing it works", async () => {
  const { api, vault, engines } = start(quiet);
  Object.assign(engines, createEngines(vault));
  expect(await api.engines.connect({ engine: "openai", key: " sk-1 " })).toBeUndefined();
  expect(vault.get("openai.api-key")).toBe("sk-1");
  await api.engines.disconnect({ engine: "openai" });
  expect(vault.names()).toEqual([]);
});

test("refuses an empty key, a bad address and a provider without keys", async () => {
  const { api, vault } = start(quiet);
  await expect(api.engines.connect({ engine: "openai", key: "" })).rejects.toThrow();
  await expect(api.engines.connect({ engine: "openai", key: "a\nb" })).rejects.toThrow();
  await expect(api.engines.connect({ engine: "claude", key: "x" })).rejects.toThrow();
  await expect(api.engines.connect({ engine: "constructor", key: "x" })).rejects.toThrow();
  await expect(
    api.engines.connect({ engine: "local", key: "x", address: "http://example.com" }),
  ).rejects.toThrow();
  expect(vault.names()).toEqual([]);
});

test("a key for one local server is not sent to the next one", async () => {
  const { api, vault } = start(quiet);
  await api.engines.connect({ engine: "local", key: "one", address: "http://localhost:1/v1" });
  await api.engines.connect({ engine: "local", key: "", address: "http://localhost:2/v1" });
  expect(vault.get(KEYS.local ?? "")).toBeUndefined();
  expect(vault.get(LOCAL_ADDRESS)).toBe("http://localhost:2/v1");
});

test("an unsafe address written straight into the vault is not used", async () => {
  const { vault } = start(quiet);
  vault.set(LOCAL_ADDRESS, "http://example.com/v1");
  expect(await createEngines(vault).local?.status()).toEqual({ state: "signed_out" });
});

test("knows which OpenAI models take photos and PDFs, and does not guess", () => {
  for (const model of [
    "gpt-6.3-astra",
    "gpt-6-luna",
    "gpt-5.4-mini",
    "gpt-4o-mini",
    "gpt-4.1",
    "o3",
  ])
    expect(openAiAccepts(model)).toEqual(["image", "pdf"]);
  for (const model of ["gpt-3.5-turbo", "gpt-4", "gpt-4-0613", "o3-mini", "gpt-6.2-cyber"])
    expect(openAiAccepts(model)).toEqual([]);
  for (const model of ["gpt-7", "gpt-60", "gpt-rosalind", "chat-latest", "ft:custom"])
    expect(openAiAccepts(model)).toBeUndefined();
});

test("each provider says what its models accept, and a local server says nothing", async () => {
  const { vault } = start(quiet);
  for (const name of ["openrouter", "gemini"]) vault.set(KEYS[name] ?? "", "k");
  vault.set(LOCAL_ADDRESS, "http://localhost:1/v1");
  const engines = createEngines(vault);
  const accepts = async (engine: string, data: object[]) => {
    vi.stubGlobal("fetch", async () => Response.json({ data }));
    return (await engines[engine]?.models())?.map((model) => model.accepts);
  };
  const entry = (id: string, input_modalities: string[]) => ({
    id,
    architecture: { input_modalities },
  });
  expect(
    await accepts("openrouter", [
      entry("a", ["text", "image", "file"]),
      entry("b", ["text", "image"]),
      entry("c", ["text"]),
      { id: "d" },
    ]),
  ).toEqual([["image", "pdf"], ["image"], [], undefined]);
  expect(await accepts("gemini", [{ id: "models/gemini-9" }, { id: "models/other" }])).toEqual([
    ["image"],
    undefined,
  ]);
  expect(await accepts("local", [entry("a", ["image"])])).toEqual([undefined]);
});

test("OpenRouter never reads a PDF itself for a fee", async () => {
  const { vault } = start(quiet);
  vault.set(KEYS.openrouter ?? "", "k");
  let body: unknown;
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response("", { status: 404 });
  });
  const files = [{ name: "a.pdf", type: "application/pdf" as const, data: Buffer.from("x") }];
  const run = createEngines(vault).openrouter?.run({ model: "m", system: "", prompt: "", files });
  await expect(run?.[Symbol.asyncIterator]().next()).rejects.toThrow("may not take photos");
  expect(body).toMatchObject({ plugins: [{ id: "file-parser", pdf: { engine: "native" } }] });
});

test("speaks in meetings with the newest quick model of Claude, Codex and Gemini, and the owner's own elsewhere", () => {
  const engines = createEngines({ get: () => undefined } as unknown as Vault);
  const listed = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
  const pick = (id: string, ...ids: string[]) => engines[id]?.forMeetings?.(listed(...ids));
  expect(pick("claude", "opus")).toBe("sonnet");
  expect(pick("codex", "gpt-6.3-astra", "gpt-5.6-luna", "gpt-6-luna", "gpt-6-sol")).toBe(
    "gpt-6-luna",
  );
  expect(
    pick(
      "gemini",
      ...["gemini-3.8-flash", "gemini-3.10-flash", "gemini-3.5-flash-lite"],
      ...["gemini-4-flash-preview", "gemini-4-pro"],
    ),
  ).toBe("gemini-3.10-flash");
  expect(pick("gemini", "gemini-4-pro")).toBeUndefined();
  for (const own of ["local", "anthropic", "openai", "openrouter"]) {
    expect(engines[own]?.forMeetings).toBeUndefined();
  }
});

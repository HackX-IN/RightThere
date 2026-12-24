import { expect, test } from "vitest";
import { createEngines, KEYS, LOCAL_ADDRESS, localAddress } from "../src/providers.ts";
import { start } from "./helpers.ts";

const quiet = async function* () {};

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

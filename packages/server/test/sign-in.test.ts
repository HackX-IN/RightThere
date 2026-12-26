import { auth } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { SignIns } from "../src/sign-in.ts";
import type { Vault } from "../src/vault.ts";

const SERVICE = "https://service.example/mcp";
const ISSUER = "https://login.example";

test("renews a lapsed sign-in with its renewal token, without the owner", async () => {
  const kept = new Map<string, string>([
    [
      "tool.one.client",
      JSON.stringify({
        client: { client_id: "ours" },
        redirectUrl: "http://127.0.0.1:8786/sign-in/callback",
      }),
    ],
    [
      "tool.one.tokens",
      JSON.stringify({ access_token: "old", token_type: "Bearer", refresh_token: "renew-me" }),
    ],
  ]);
  const vault = {
    get: (name: string) => kept.get(name),
    set: (name: string, value: string) => void kept.set(name, value),
    delete: (name: string) => void kept.delete(name),
  } as unknown as Vault;
  const asked: string[] = [];
  const service = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return Response.json({ resource: SERVICE, authorization_servers: [ISSUER] });
    }
    if (url.pathname.startsWith("/.well-known/")) {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    asked.push(String(new URLSearchParams(init?.body as URLSearchParams).get("grant_type")));
    return Response.json({ access_token: "new", token_type: "Bearer" });
  };

  const result = await auth(new SignIns(vault).provider("one"), {
    serverUrl: SERVICE,
    fetchFn: service,
  });

  expect(asked).toEqual(["refresh_token"]);
  expect(result).toBe("AUTHORIZED");
  expect(kept.get("tool.one.tokens")).toContain('"new"');
});

import { expect, test } from "vitest";
import { readComposioAnswer } from "../src/composio.ts";

test("takes a link to allow access only when it is Composio's own", () => {
  const link = "https://connect.composio.dev/link/abc123";
  expect(readComposioAnswer(`{"redirect_url":"${link}"}`)).toEqual({ state: "sign_in", url: link });
  for (const other of [
    "https://composio.dev.example.com/link",
    "https://user@connect.composio.dev/x",
    "http://connect.composio.dev/x",
    "https://evil.example/composio.dev",
  ]) {
    expect(readComposioAnswer(`{"redirect_url":"${other}"}`), other).toEqual({ state: "unknown" });
  }
});

test("says connected only when the answer says a connection is active", () => {
  expect(readComposioAnswer('{"summary":{"active_connections":1}}')).toEqual({
    state: "connected",
  });
  expect(readComposioAnswer('{"status": "ACTIVE"}')).toEqual({ state: "connected" });
  expect(readComposioAnswer('{"summary":{"active_connections":0}}')).toEqual({ state: "unknown" });
});

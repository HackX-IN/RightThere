import { expect, test } from "vitest";
import { readComposioAnswer } from "../src/composio.ts";

test("takes a link to allow access only when it is Composio's own", () => {
  const link = "https://connect.composio.dev/link/abc123";
  expect(readComposioAnswer(`{"redirect_url":"${link}"}`).url).toBe(link);
  for (const other of [
    "https://composio.dev.example.com/link",
    "https://user@connect.composio.dev/x",
    "http://connect.composio.dev/x",
    "https://evil.example/composio.dev",
  ]) {
    expect(readComposioAnswer(`{"redirect_url":"${other}"}`).url, other).toBeUndefined();
  }
});

test("finds the working accounts of each app, however they are nested", () => {
  const answer = JSON.stringify({
    data: {
      results: {
        gmail: {
          accounts: [
            { id: "ca_1", alias: "work", status: "ACTIVE" },
            { id: "ca_2", user_info: { email: "me@example.com" }, status: "active" },
            { id: "ca_3", status: "EXPIRED" },
          ],
        },
        slack: { status: "initiated", id: "ca_4" },
      },
      list: [{ toolkit: "notion", connected_account_id: "ca_5", status: "ACTIVE" }],
    },
  });
  expect(readComposioAnswer(answer).accounts).toEqual({
    gmail: [
      { id: "ca_1", name: "work" },
      { id: "ca_2", name: "me@example.com" },
    ],
    notion: [{ id: "ca_5", name: "" }],
  });
  expect(readComposioAnswer("Something went wrong.")).toEqual({ accounts: {} });
});

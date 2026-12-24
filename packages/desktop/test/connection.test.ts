import { describe, expect, it } from "vitest";
import { isTrusted, opensInBrowser, remoteInput, savedRemote } from "../src/connection.ts";

const key = "k".repeat(43);

describe("a server address", () => {
  it.each([
    ["bots.example.com", "https://bots.example.com"],
    [" https://bots.example.com:8443/ ", "https://bots.example.com:8443"],
    ["http://localhost:9000", "http://localhost:9000"],
  ])("accepts %s", (address, origin) => {
    expect(remoteInput.parse({ address, key }).address).toBe(origin);
  });

  it.each([
    "http://bots.example.com",
    "http://localhost.example.com",
    "https://me:secret@bots.example.com",
    "https://bots.example.com/path",
    "https://bots.example.com/?key=1",
    "file:///C:/Windows",
    "javascript:alert(1)",
    "",
  ])("refuses %s", (address) => {
    expect(remoteInput.safeParse({ address, key }).success).toBe(false);
  });

  it("refuses a saved file that someone changed to plain http", () => {
    const saved = { origin: "http://bots.example.com", key: "QUJD" };
    expect(savedRemote.safeParse(saved).success).toBe(false);
  });
});

describe("who may ask for the key", () => {
  const current = { kind: "local", origin: "http://127.0.0.1:8786", key } as const;

  it("is only the app's own page", () => {
    expect(isTrusted({ isMainFrame: true, origin: current.origin }, current)).toBe(true);
  });

  it.each([
    { isMainFrame: false, origin: current.origin },
    { isMainFrame: true, origin: "http://127.0.0.1:9999" },
    { isMainFrame: true, origin: "null" },
    { isMainFrame: true, origin: "" },
  ])("is not %o", (sender) => {
    expect(isTrusted(sender, current)).toBe(false);
  });

  it("is nobody before a server is open", () => {
    expect(isTrusted({ isMainFrame: true, origin: "" }, undefined)).toBe(false);
  });
});

it("opens only web links outside the app", () => {
  expect(opensInBrowser("https://example.com")).toBe(true);
  for (const link of ["file:///C:/a.exe", "ms-settings:", "javascript:alert(1)", "nonsense"]) {
    expect(opensInBrowser(link)).toBe(false);
  }
});

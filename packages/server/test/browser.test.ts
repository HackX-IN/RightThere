import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { BrowserTools } from "../src/browser.ts";
import { NotStartedError } from "../src/tool-source.ts";

const closed = new Error("locator.ariaSnapshot: Target page, context or browser has been closed");
/** A browser whose window goes away when the page is used. */
const page = new Proxy(
  {},
  {
    get: (_, name) => {
      if (name === "then") return undefined;
      if (name === "isClosed") return () => true;
      if (name === "on" || name === "once") return () => {};
      return () => {
        throw closed;
      };
    },
  },
);
vi.mock("../src/chrome.ts", async (original) => ({
  ...(await original<typeof import("../src/chrome.ts")>()),
  withInstalledBrowser: async () => ({
    pages: () => [page],
    on: () => {},
    once: () => {},
    close: async () => {},
  }),
}));

it("says that the browser was closed when a search or a read breaks off", async () => {
  const tools = new BrowserTools(tmpdir());
  for (const [tool, input] of [
    ["search", { query: "trains" }],
    ["read", {}],
  ] as const) {
    const failure = await tools.call(tool, input, undefined, "bot").catch((error) => error);
    expect(failure).toBeInstanceOf(NotStartedError);
    expect(failure.message).toContain("browser was closed");
  }
  // A click may have happened before the window went away.
  const click = { page: "https://example.com", ref: "e1", text: "Buy" };
  const failure = await tools.call("click", click, undefined, "bot").catch((error) => error);
  expect(failure).not.toBeInstanceOf(NotStartedError);
  await tools.close();
});

it("keeps the bot out while the owner uses its browser", async () => {
  const tools = new BrowserTools(tmpdir());
  const release = tools.hold("bot");
  const failure = await tools.call("read", {}, undefined, "bot").catch((error) => error);
  expect(failure).toBeInstanceOf(NotStartedError);
  expect(failure.message).toContain("owner is using");
  release();
  release();
  const after = await tools.call("read", {}, undefined, "bot").catch((error) => error);
  expect(after.message).not.toContain("owner is using");
  await tools.close();
});

it("removes the sign-ins of deleted bots and keeps those of the others", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rightthere-browser-"));
  for (const name of ["kept", "deleted"]) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "Cookies"), "session");
  }
  await new BrowserTools(dir).keepOnly(["kept"]);
  expect(existsSync(join(dir, "kept", "Cookies"))).toBe(true);
  expect(existsSync(join(dir, "deleted"))).toBe(false);
  await new BrowserTools(join(dir, "never-made")).keepOnly([]);
  rmSync(dir, { recursive: true });
});

it("lists what a search found, opens only what was found, and only web pages", async () => {
  const tools = new BrowserTools(tmpdir(), async () => ({
    pages: [
      { title: "Night trains", url: "https://example.com/trains" },
      { title: "Trick", url: "javascript:alert(1)" },
    ],
    summary: "There are three.",
  }));
  const { text } = await tools.call("search", { query: "trains" }, undefined, "bot");
  expect(text).toContain("[ref=r1] Night trains: https://example.com/trains");
  expect(text).toContain("There are three.");
  expect(text).not.toContain("javascript:");
  // Nothing was found under this number, or by another bot.
  for (const [ref, bot] of [
    ["r2", "bot"],
    ["r1", "other"],
  ] as const) {
    const failure = await tools.call("follow", { ref }, undefined, bot).catch((error) => error);
    expect(failure).toBeInstanceOf(NotStartedError);
  }
  await tools.close();
});

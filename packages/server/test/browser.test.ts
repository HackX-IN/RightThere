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
    once: () => {},
    close: async () => {},
  }),
}));

it("says that the window was closed when a search or a read breaks off", async () => {
  const tools = new BrowserTools(tmpdir());
  for (const [tool, input] of [
    ["search", { query: "trains" }],
    ["read", {}],
  ] as const) {
    const failure = await tools.call(tool, input, undefined, "bot").catch((error) => error);
    expect(failure).toBeInstanceOf(NotStartedError);
    expect(failure.message).toContain("window was closed");
  }
  // A click may have happened before the window went away.
  const click = { page: "https://example.com", ref: "e1", text: "Buy" };
  const failure = await tools.call("click", click, undefined, "bot").catch((error) => error);
  expect(failure).not.toBeInstanceOf(NotStartedError);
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

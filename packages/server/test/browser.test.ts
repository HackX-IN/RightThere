import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { BrowserTools } from "../src/browser.ts";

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

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleInstaller, loginProgram } from "../src/installer.ts";

let root = "";
let program = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rightthere-"));
  mkdirSync(join(root, "app-1.0.0"));
  program = join(root, "app-1.0.0", "RightThere.exe");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the Windows installer", () => {
  it("is not mixed up with a normal start", () => {
    for (const argument of [undefined, "--hidden", "--squirrel-firstrun", "constructor"]) {
      expect(handleInstaller(argument, program, () => expect.unreachable())).toBe(false);
    }
  });

  it("stops starting the app at login once it is removed", () => {
    let forgotten = 0;
    expect(handleInstaller("--squirrel-install", program, () => forgotten++)).toBe(true);
    expect(forgotten).toBe(0);
    expect(handleInstaller("--squirrel-uninstall", program, () => forgotten++)).toBe(true);
    expect(forgotten).toBe(1);
  });

  it("starts whichever version is installed at login", () => {
    expect(loginProgram(program, ["--hidden"])).toEqual({ path: program, args: ["--hidden"] });
    writeFileSync(join(root, "Update.exe"), "");
    expect(loginProgram(program, ["--hidden"])).toEqual({
      path: join(root, "Update.exe"),
      args: ["--processStart", "RightThere.exe", "--process-start-args", "--hidden"],
    });
  });
});

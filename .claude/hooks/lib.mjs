import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..", "..");
export const handoff = join(root, "docs", "HANDOFF.md");

export function readInput() {
  return JSON.parse(readFileSync(0, "utf8"));
}

export function git(...args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    }).trimEnd();
  } catch {
    return "";
  }
}

export function modifiedAt(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

/** When the newest uncommitted file, other than the handoff itself, was last changed. */
export function newestChange() {
  const changed = git("ls-files", "-z", "--modified", "--others", "--exclude-standard")
    .split("\0")
    .filter((path) => path && path !== "docs/HANDOFF.md");
  const times = changed.map((path) => modifiedAt(join(root, path)));
  return Math.max(0, Number(git("log", "-1", "--format=%ct")) * 1000, ...times);
}

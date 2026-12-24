import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { readInput, root } from "./lib.mjs";

const file = readInput().tool_input?.file_path;
const biome = join(root, "node_modules", "@biomejs", "biome", "bin", "biome");
const inside = typeof file === "string" ? relative(root, file) : "..";

if (
  !inside.startsWith("..") &&
  !isAbsolute(inside) &&
  /\.(?:[cm]?[jt]sx?|jsonc?|css)$/.test(inside) &&
  existsSync(biome)
) {
  const result = spawnSync(
    process.execPath,
    [biome, "check", "--write", "--no-errors-on-unmatched", "--colors=off", file],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) {
    // Exit code 2 shows this to Claude so it can fix the file.
    console.error(`${result.stdout}${result.stderr}`.slice(0, 4000));
    process.exitCode = 2;
  }
}

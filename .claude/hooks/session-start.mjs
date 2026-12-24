import { existsSync, readFileSync } from "node:fs";
import { git, handoff, modifiedAt, newestChange } from "./lib.mjs";

const changes = git("status", "--short").split("\n").filter(Boolean);
const lines = [
  "RightThere handoff (docs/HANDOFF.md):",
  "",
  existsSync(handoff) ? readFileSync(handoff, "utf8").trim() : "Missing. Create it with /handoff.",
  "",
  `Git: branch ${git("branch", "--show-current") || "unknown"}, ${changes.length} uncommitted.`,
  ...changes.slice(0, 15),
];
if (newestChange() > modifiedAt(handoff) + 60_000) {
  lines.push(
    "",
    "Files changed after this handoff was written. Check the code before trusting it.",
  );
}
console.log(lines.join("\n"));

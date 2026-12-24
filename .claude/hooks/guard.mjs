// A safety net against common mistakes, not a security boundary.
import { basename } from "node:path";
import { readInput } from "./lib.mjs";

const SECRETS = [
  ["an Anthropic or OpenAI key", /\bsk-(?:ant-|proj-)?[\w-]{32,}/],
  ["a Google API key", /\bAIza[\w-]{35}/],
  ["a GitHub token", /\b(?:gh[pousr]_\w{36,}|github_pat_\w{60,})/],
  ["a Slack token", /\bxox[abeprs]-[\w-]{20,}/],
  ["a Telegram bot token", /\b\d{8,10}:[\w-]{35}\b/],
  ["a private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
];

const ENV_FILE = /^\.env(?:\.(?!example$).+)?$/;
const READS_ENV =
  /\b(?:cat|type|less|more|head|tail|grep|rg|sed|awk|cp|copy|source|gc|Get-Content|Select-String|Copy-Item)\b[^|;&\n]*[\s"'/\\]\.env(?!\.example)(?:\.\w+)?(?:["'\s;|&)]|$)/i;

export function check({ tool_name: tool, tool_input: input = {} }) {
  const text = [input.command, input.content, input.new_string, input.new_source]
    .filter((value) => typeof value === "string")
    .join("\n");
  const secret = SECRETS.find(([, pattern]) => pattern.test(text));
  if (secret) {
    return deny(
      `This contains what looks like ${secret[0]}. Keep it out; the owner fills in .env.`,
    );
  }

  const path = input.file_path ?? input.notebook_path;
  if (typeof path === "string" && ENV_FILE.test(basename(path.replaceAll("\\", "/")))) {
    return deny("Only the owner edits .env. Add new names to .env.example without values.");
  }
  if (tool !== "Bash" && tool !== "PowerShell") return undefined;

  const command = input.command ?? "";
  if (READS_ENV.test(command)) return deny("Do not read .env. Ask the owner to check it.");
  if (/\bgit\b[^|;&\n]*\s--no-verify\b/.test(command)) {
    return deny("Do not skip git checks. Fix what they report.");
  }
  if (/\bgit\b[^|;&\n]*\spush\b[^|;&\n]*\s(?:--force(?!-with-lease)|-f\b)/.test(command)) {
    return deny("Force pushing can destroy work.");
  }
  if (/\bgit\b[^|;&\n]*\s(?:push|reset\s+--hard|clean\s+-\w*f\w*)\b/.test(command)) {
    return { decision: "ask", reason: "This publishes or discards work. The owner decides." };
  }
  return undefined;
}

function deny(reason) {
  return { decision: "deny", reason };
}

if (import.meta.main) {
  const result = check(readInput());
  if (result) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: result.decision,
          permissionDecisionReason: result.reason,
        },
      }),
    );
  }
}

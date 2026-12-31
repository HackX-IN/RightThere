import type { ProgramServer } from "./mcp.ts";

/** A program from the owner's file as they see it before they add it. */
export interface ShownProgram {
  name: string;
  command: string;
  /** A package that would be downloaded in its newest version each time. */
  unpinned?: string;
}

/** Programs that download what they run. */
const RUNNERS = new Set(["npx", "pnpx", "bunx", "uvx"]);
const SECRET = /key|token|secret|passw|auth|credential/i;
const VERSION = /^(@?[^@=]+)(?:@|==)v?\d+(?:\.\d+)+[\w.+-]*$/;

/** Keys in the command stay in the file: only that they are there is shown. */
export function showProgram(name: string, { command, args, env }: ProgramServer): ShownProgram {
  let hideNext = false;
  const shown = args.map((arg) => {
    if (hideNext) {
      hideNext = false;
      return "[hidden]";
    }
    if (!/^--?\w/.test(arg) || !SECRET.test(arg)) return /\s/.test(arg) ? JSON.stringify(arg) : arg;
    const [flag, value] = arg.split("=", 2);
    hideNext = value === undefined;
    return hideNext ? arg : `${flag}=[hidden]`;
  });
  const variables = Object.keys(env).map((key) => `${key}=[hidden]`);
  const unpinned = unpinnedPackage(command, args);
  return {
    ...{ name, command: [...variables, command, ...shown].join(" ") },
    ...(unpinned && { unpinned }),
  };
}

/** The package without a full version, if this command downloads one. */
export function unpinnedPackage(command: string, args: string[]): string | undefined {
  if (!RUNNERS.has(command)) return;
  const named = args.flatMap((arg, at) => {
    const [flag = "", value] = arg.split("=", 2);
    return ["-p", "--package", "--from", "--with"].includes(flag)
      ? [value ?? args[at + 1] ?? ""]
      : [];
  });
  const first = args.find((arg) => !arg.startsWith("-"));
  const packages = named.length > 0 ? named : [first ?? ""];
  return packages.find((one) => !VERSION.test(one));
}

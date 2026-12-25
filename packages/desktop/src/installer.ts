import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const TIMEOUT_MS = 15_000;

/** The Windows installer's own program, next to the folder of the installed version. */
export function updater(program: string): string | undefined {
  const path = resolve(dirname(program), "..", "Update.exe");
  return existsSync(path) ? path : undefined;
}

/**
 * The Windows installer (Squirrel) starts the app with one of these when it installs, updates or
 * removes it. The app then only sets its shortcuts. True when that was the case.
 */
export function handleInstaller(
  argument: string | undefined,
  program: string,
  forget: () => void,
): boolean {
  const steps: Record<string, string | undefined> = {
    "--squirrel-install": "--createShortcut",
    "--squirrel-updated": "--createShortcut",
    "--squirrel-uninstall": "--removeShortcut",
    "--squirrel-obsolete": "",
  };
  const step = Object.hasOwn(steps, argument ?? "") ? steps[argument ?? ""] : undefined;
  if (step === undefined) return false;
  if (step === "--removeShortcut") forget();
  const update = updater(program);
  if (step && update) spawnSync(update, [step, basename(program)], { timeout: TIMEOUT_MS });
  return true;
}

/** What Windows starts at login. The version's own folder changes with every update. */
export function loginProgram(program: string, args: string[]): { path: string; args: string[] } {
  const update = updater(program);
  if (!update) return { path: program, args };
  return {
    path: update,
    args: ["--processStart", basename(program), "--process-start-args", args.join(" ")],
  };
}

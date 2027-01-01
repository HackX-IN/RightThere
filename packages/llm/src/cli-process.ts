// Adapted from Rakazo (Apache-2.0) and changed. See NOTICE.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

export interface CliCommand {
  command: string;
  /** Arguments that always come first, for example a script path in tests. */
  prefixArgs?: string[];
}

const PASSED_ENV = new Set([
  "PATH",
  "PATHEXT",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "USERPROFILE",
  "USER",
  "USERNAME",
  "LOGNAME",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "TZ",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "NODE_EXTRA_CA_CERTS",
]);

/**
 * The child's whole environment, built from an allowlist. API keys and RightThere's own secrets
 * stay out, so a CLI can only use the sign-in its owner made, and never bills a stray API key.
 */
export function cliEnv(
  source: NodeJS.ProcessEnv,
  extraNames: string[] = [],
): Record<string, string> {
  const extra = new Set(extraNames);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && (PASSED_ENV.has(name.toUpperCase()) || extra.has(name))) {
      env[name] = value;
    }
  }
  return env;
}

/**
 * Finds an installed CLI. Desktop apps on macOS do not inherit the shell's PATH, so the usual
 * install folders are searched too. On Windows only .exe files count: running a .cmd shim needs a
 * shell, which would make arguments injectable.
 */
export function findCli(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const pathValue = Object.entries(env).find(([key]) => key.toUpperCase() === "PATH")?.[1] ?? "";
  const file = process.platform === "win32" ? `${name}.exe` : name;
  const folders = [
    ...pathValue.split(delimiter).filter((folder) => isAbsolute(folder)),
    join(homedir(), ".local", "bin"),
    ...(process.platform === "win32" ? [] : ["/opt/homebrew/bin", "/usr/local/bin"]),
  ];
  return folders.map((folder) => join(folder, file)).find(isExecutable);
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function startCli(
  cli: CliCommand,
  args: string[],
  options: { cwd: string; env: Record<string, string> },
): ChildProcessWithoutNullStreams {
  return spawn(cli.command, [...(cli.prefixArgs ?? []), ...args], {
    ...options,
    stdio: "pipe",
    windowsHide: true,
    // Its own process group, so stopping it also stops whatever it started.
    detached: process.platform !== "win32",
  });
}

/** Stops the CLI and everything it started. Never blocks: other bots may be talking. */
export async function stopCli(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      windowsHide: true,
      stdio: "ignore",
    });
    await new Promise<void>((resolve) => {
      killer.once("close", () => resolve());
      killer.once("error", () => {
        child.kill();
        resolve();
      });
    });
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

export interface CapturedOutput {
  code: number | null;
  stdout: string;
}

const MAX_CAPTURE_CHARS = 1_000_000;

/** Runs a short command to completion, such as a version check. */
export function captureCli(
  cli: CliCommand,
  args: string[],
  options: {
    cwd: string;
    env: Record<string, string>;
    timeoutMs: number;
    signal?: AbortSignal;
    input?: string;
    /** The same command, when it was started ahead and waits for its input. */
    started?: ChildProcessWithoutNullStreams;
    /** Everything that is wanted was printed. Some CLIs take most of a second to end after that. */
    isDone?: (stdout: string) => boolean;
  },
): Promise<CapturedOutput> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const child = options.started ?? startCli(cli, args, options);
    let stdout = "";
    const stop = (reason: unknown) => {
      void stopCli(child);
      reject(reason);
    };
    const onAbort = () => stop(options.signal?.reason);
    const timer = setTimeout(() => stop(new Error("The command timed out.")), options.timeoutMs);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const cleanUp = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout = (stdout + chunk).slice(0, MAX_CAPTURE_CHARS);
      if (!options.isDone?.(stdout)) return;
      cleanUp();
      resolve({ code: 0, stdout });
      void stopCli(child);
    });
    child.stderr.resume();
    child.stdin.on("error", () => {}).end(options.input ?? "");
    child.once("error", (error) => {
      cleanUp();
      reject(error);
    });
    child.once("close", (code) => {
      cleanUp();
      resolve({ code, stdout });
    });
  });
}

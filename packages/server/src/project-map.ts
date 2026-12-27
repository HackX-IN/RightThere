/**
 * A short picture of a project folder for a model to read: its parts, how they use each other and
 * what was worked on lately. It reads names, commit subjects, the README and the manifests only.
 */
import { execFile } from "node:child_process";
import { lstat, readdir, readFile } from "node:fs/promises";
import { devNull } from "node:os";
import { join, posix } from "node:path";
import { promisify } from "node:util";
import { cliEnv } from "@rightthere/llm";

const run = promisify(execFile);
const MAX_MAP = 4000;
const MAX_FILES = 5000;
const MAX_READ = 200_000;
const COMMITS = 200;
const SHOWN = 15;
const PARTS = 14;
const SKIPPED = new Set([
  ...[".git", "node_modules", "dist", "build", "out", "target", "vendor", "coverage"],
  ...[".next", ".venv", "venv", "__pycache__", "Pods", "DerivedData"],
]);
const LOCKS = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock)$/;

/**
 * A repository's own settings can name programs for git to run. These switch that off for the few
 * commands used here, none of which looks at what changed in the working folder.
 */
async function git(folder: string, args: string[], signal: AbortSignal): Promise<string> {
  const safe = [
    ...["-c", "core.fsmonitor=false", "-c", `core.hooksPath=${devNull}`],
    ...["-c", "core.quotepath=false", "-C", folder],
  ];
  const { stdout } = await run("git", [...safe, ...args], {
    signal,
    timeout: 15_000,
    maxBuffer: 20_000_000,
    windowsHide: true,
    env: {
      ...cliEnv(process.env),
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
      GIT_NO_LAZY_FETCH: "1",
    },
  });
  return stdout.trim();
}

/** The commit a folder is at, or "" when it is no repository or git is not installed. */
export const headOf = (folder: string, signal: AbortSignal) =>
  git(folder, ["rev-parse", "HEAD"], signal).catch(() => "");

/** Names that look like keys or addresses do not go to a model. */
const hide = (text: string) =>
  text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[address]")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}\b/g, "[hidden]");

/** A link could point anywhere on the computer, so only a plain file is read. */
async function read(folder: string, name: string): Promise<string> {
  try {
    const path = join(folder, name);
    const found = await lstat(path);
    return found.isFile() && found.size <= MAX_READ ? await readFile(path, "utf8") : "";
  } catch {
    return "";
  }
}

async function walk(folder: string, signal: AbortSignal): Promise<string[]> {
  const files: string[] = [];
  const open = [""];
  while (open.length > 0 && files.length < MAX_FILES) {
    signal.throwIfAborted();
    const at = open.shift() ?? "";
    const entries = await readdir(join(folder, at), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = at ? posix.join(at, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name) && !entry.name.startsWith(".")) open.push(path);
      } else if (entry.isFile()) files.push(path);
    }
  }
  return files.slice(0, MAX_FILES);
}

interface Manifest {
  name?: string;
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

async function manifest(folder: string, at: string): Promise<Manifest> {
  try {
    const found: unknown = JSON.parse(await read(folder, posix.join(at, "package.json")));
    return found && typeof found === "object" ? found : {};
  } catch {
    return {};
  }
}

interface Commit {
  date: string;
  subject: string;
  files: string[];
}

async function history(folder: string, signal: AbortSignal): Promise<Commit[]> {
  const log = await git(
    folder,
    [
      ...["log", "--no-show-signature", "--no-ext-diff", "--no-textconv", "--relative"],
      ...["--name-only", "--date=short", `-n${COMMITS}`, "--pretty=format:%x01%ad%x09%s"],
    ],
    signal,
  );
  return log
    .split("\u0001")
    .filter(Boolean)
    .map((entry) => {
      const [first = "", ...files] = entry.split("\n").filter(Boolean);
      const [date = "", subject = ""] = first.split("\t");
      return { date, subject, files };
    });
}

/** The folders that are packages of their own, or else the folders at the top. */
function partsOf(files: string[]): string[] {
  const packages = files
    .filter((file) => file.endsWith("/package.json") && file.split("/").length <= 3)
    .map((file) => posix.dirname(file));
  const top = files.filter((file) => file.includes("/")).map((file) => file.split("/")[0] ?? "");
  const covered = new Set(packages.map((path) => path.split("/")[0]));
  return [...new Set([...packages, ...top.filter((name) => !covered.has(name))])];
}

const count = <T>(values: T[]) => {
  const found = new Map<T, number>();
  for (const value of values) found.set(value, (found.get(value) ?? 0) + 1);
  return found;
};

export async function mapProject(folder: string, signal: AbortSignal): Promise<string> {
  const head = await headOf(folder, signal);
  const files = head
    ? (await git(folder, ["ls-files", "-z"], signal)).split("\0").filter(Boolean)
    : await walk(folder, signal);
  const commits = head ? await history(folder, signal) : [];
  const parts = partsOf(files);
  const partOf = (file: string) =>
    parts.find((part) => file.startsWith(`${part}/`)) ?? "(top folder)";
  const sizes = count(files.map(partOf));
  const touched = count(commits.flatMap(({ files }) => [...new Set(files.map(partOf))]));
  const shown = parts
    .toSorted(
      (a, b) =>
        (touched.get(b) ?? 0) - (touched.get(a) ?? 0) || (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0),
    )
    .slice(0, PARTS);

  const manifests = await Promise.all(shown.map((part) => manifest(folder, part)));
  const names = new Map(manifests.map((found, at) => [found.name ?? "", at]));
  const boxes = shown.map((part, at) => {
    const lately = touched.get(part);
    const note = `${sizes.get(part) ?? 0} files${lately ? `, in ${lately} recent commits` : ""}`;
    return `  p${at}["${part.replaceAll('"', "")} (${note})"]`;
  });
  const arrows = manifests.flatMap((found, at) =>
    Object.keys({ ...found.dependencies, ...found.devDependencies }).flatMap((name) => {
      const to = names.get(name);
      return name && to !== undefined && to !== at ? [`  p${at} --> p${to}`] : [];
    }),
  );

  const readme = files.find((file) => /^readme(\.md|\.txt)?$/i.test(file));
  const about = readme
    ? (await read(folder, readme))
        .replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|```[\s\S]*?```/g, "")
        // A list of links says nothing without what they lead to.
        .replace(/^\s*[-*] \[.*$/gm, "")
        .replace(/\n{2,}/g, "\n")
        .trim()
        .slice(0, 600)
    : "";
  const scripts = Object.keys((await manifest(folder, "")).scripts ?? {}).slice(0, 12);
  const often = [...count(commits.flatMap(({ files }) => files.filter((f) => !LOCKS.test(f))))]
    .filter(([, times]) => times > 1)
    .toSorted(([, a], [, b]) => b - a)
    .slice(0, 8);

  const branch = head ? await git(folder, ["rev-parse", "--abbrev-ref", "HEAD"], signal) : "";
  const text = [
    head
      ? `Git branch ${branch}, ${files.length} files, last commit ${commits[0]?.date ?? "unknown"}.`
      : `${files.length} files. No git history.`,
    about && `## What it says about itself\n${about}`,
    boxes.length > 0 &&
      `## Parts, and which uses which\n\`\`\`mermaid\nflowchart TD\n${[...boxes, ...arrows].join("\n")}\n\`\`\``,
    scripts.length > 0 && `Commands: ${scripts.join(", ")}`,
    commits.length > 0 &&
      `## Recent work, newest first\n${commits
        .slice(0, SHOWN)
        .map(({ date, subject, files }) => {
          const where = [...new Set(files.map(partOf))]
            .filter((part) => part !== "(top folder)")
            .slice(0, 3)
            .join(", ");
          return `- ${date}: ${subject.slice(0, 100)}${where ? ` (${where})` : ""}`;
        })
        .join("\n")}`,
    often.length > 0 &&
      `## Files that change most\n${often.map(([file, times]) => `- ${file} (${times})`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return hide(text).slice(0, MAX_MAP);
}

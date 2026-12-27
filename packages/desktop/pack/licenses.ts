import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const WORKSPACES = ["web", "server", "llm", "desktop"];
/** Built into the web app, though only tools of the build name them. */
const BUILT_IN = ["simple-icons", "tailwindcss"];
const TEXT = /^(licen[cs]e|copying|notice)/i;

interface Manifest {
  name: string;
  version: string;
  license?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const manifestOf = (folder: string) =>
  JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Manifest;

function find(name: string, from: string): string | undefined {
  for (let folder = from; folder !== dirname(folder); folder = dirname(folder)) {
    const candidate = join(folder, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
  }
  return undefined;
}

/** The licence texts of every package the app carries, which their licences ask for. */
export function writeThirdPartyLicences(root: string, file: string): number {
  const found = new Map<string, string>();
  const visit = (name: string, from: string) => {
    const folder = find(name, from);
    // An optional part for another system is not installed, so it is not shipped either.
    if (!folder) return;
    const { version, license, dependencies, optionalDependencies } = manifestOf(folder);
    const id = `${name} ${version}`;
    if (name.startsWith("@rightthere/") || found.has(id)) return;
    const texts = readdirSync(folder)
      .filter((entry) => TEXT.test(entry))
      .map((entry) => readFileSync(join(folder, entry), "utf8").trim());
    found.set(id, [`${id} (${license ?? "see below"})`, ...texts].join("\n\n"));
    for (const next of Object.keys({ ...dependencies, ...optionalDependencies })) {
      visit(next, folder);
    }
  };
  for (const workspace of WORKSPACES) {
    const folder = join(root, "packages", workspace);
    for (const name of Object.keys(manifestOf(folder).dependencies ?? {})) visit(name, folder);
  }
  for (const name of BUILT_IN) visit(name, join(root, "packages", "web"));
  const blocks = [...found].sort(([a], [b]) => a.localeCompare(b)).map(([, block]) => block);
  writeFileSync(file, `${blocks.join(`\n\n${"-".repeat(72)}\n\n`)}\n`);
  return found.size;
}

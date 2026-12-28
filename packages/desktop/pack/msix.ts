/**
 * Makes the Microsoft Store package from the app that `pnpm package` built, on Windows:
 * `node packages/desktop/pack/msix.ts`. It is not signed: the Store signs what it publishes.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appxManifest } from "./appx-manifest.ts";

if (process.platform !== "win32") throw new Error("The Store package is built on Windows.");

const desktop = join(import.meta.dirname, "..");
const app = join(desktop, "dist/RightThere-win32-x64");
if (!existsSync(app)) throw new Error("Build the app first: pnpm package");
const { version } = JSON.parse(readFileSync(join(desktop, "package.json"), "utf8")) as {
  version: string;
};

// The defaults make a package for trying out. One for the Store needs the app's own three values.
const identity = {
  name: process.env.MSIX_NAME || "RightThere.Test",
  publisher: process.env.MSIX_PUBLISHER || "CN=RightThere Test",
  publisherName: process.env.MSIX_PUBLISHER_NAME || "RightThere",
};

const layout = join(desktop, "dist/msix");
rmSync(layout, { recursive: true, force: true });
cpSync(app, join(layout, "app"), { recursive: true });
cpSync(join(desktop, "icons/msix"), join(layout, "assets"), { recursive: true });
writeFileSync(join(layout, "AppxManifest.xml"), appxManifest(identity, version));

const kits = join(process.env["ProgramFiles(x86)"] ?? "", "Windows Kits", "10", "bin");
const makeappx = readdirSync(kits)
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  .map((sdk) => join(kits, sdk, "x64", "makeappx.exe"))
  .find((path) => existsSync(path));
if (!makeappx) throw new Error("makeappx.exe is missing: install the Windows SDK.");

const out = join(desktop, `dist/RightThere-${version}.msix`);
execFileSync(makeappx, ["pack", "/o", "/d", layout, "/p", out], { stdio: "inherit" });
console.log(`Store package: ${out}`);

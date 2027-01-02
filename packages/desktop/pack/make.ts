/**
 * Builds the app people install, for the system this runs on: `pnpm package`.
 *
 * Node does not run TypeScript from inside an installed app's packages, so our own code is bundled
 * into JavaScript. It keeps its place in the folders, because it finds its icons, migrations and web
 * pages from there. Packages from npm that hold native code or data files are copied as they are.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { FuseV1Options, FuseVersion, flipFuses } from "@electron/fuses";
import { packager } from "@electron/packager";
import { createWindowsInstaller } from "electron-winstaller";
import { rolldown } from "rolldown";
import { writeThirdPartyLicences } from "./licenses.ts";

const root = join(import.meta.dirname, "../../..");
const out = join(import.meta.dirname, "../dist");
const stage = join(out, "stage");
const icons = join(import.meta.dirname, "../icons");
const COPIED = [
  "@napi-rs/keyring",
  "better-sqlite3",
  "opusscript",
  "playwright-core",
  "pyodide",
  "sherpa-onnx-node",
];

/** Needed only to compile, or only outside the browser tab that Python runs in. */
const SKIPPED = ["@types/emscripten", "node-addon-api", "ws"];
/** Help for people who write code. Licences and notices always stay. */
const FOR_DEVELOPERS = /\.(map|d\.[cm]?ts)$|(^|\/)(README|CHANGELOG)\.md$/;
/** Large parts that the app never runs. Paths start at the folder of the package. */
const UNUSED: Record<string, RegExp> = {
  // The source of SQLite, and the builds for other systems.
  "better-sqlite3": new RegExp(
    `^(deps|src|binding\\.gyp)(/|$)|^prebuilds/(?!${process.platform}\\w*-${process.arch}\\.node$)`,
  ),
  // The recorder, trace viewer, reports, installers and command line. Bots only drive a browser.
  "playwright-core": /^(bin|types|lib\/vite|lib\/tools)(\/|$)/,
  pyodide: /^console(-v2)?\.html$/,
};

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}
const manifest = (folder: string): Manifest =>
  JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));

/** The folder of a package as seen from another one. */
function locate(name: string, from: string): string | undefined {
  for (const place of createRequire(join(from, "package.json")).resolve.paths(name) ?? []) {
    if (existsSync(join(place, name, "package.json"))) return realpathSync(join(place, name));
  }
  return undefined;
}

const copied = new Map<string, string>();
function copyPackage(name: string, from: string, optional = false): void {
  const folder = locate(name, from);
  if (!folder) {
    if (optional) return;
    throw new Error(`${name} is not installed.`);
  }
  const { version, dependencies = {}, optionalDependencies = {} } = manifest(folder);
  const before = copied.get(name);
  if (before === version) return;
  if (before) throw new Error(`Two versions of ${name}: ${before} and ${version}.`);
  copied.set(name, version);
  cpSync(folder, join(stage, "node_modules", name), {
    recursive: true,
    dereference: true,
    filter: (path) => {
      const inside = relative(folder, path).replaceAll("\\", "/");
      return (
        basename(path) !== "node_modules" &&
        !FOR_DEVELOPERS.test(inside) &&
        !UNUSED[name]?.test(inside)
      );
    },
  });
  for (const next of Object.keys(dependencies)) {
    if (!SKIPPED.includes(next)) copyPackage(next, folder, next in optionalDependencies);
  }
  for (const next of Object.keys(optionalDependencies)) copyPackage(next, folder, true);
}

async function bundle(name: "desktop" | "server"): Promise<void> {
  const from = join(root, "packages", name);
  const build = await rolldown({
    // The PDF reader runs as a worker, so it needs a file of its own beside the main one.
    input: {
      main: join(from, "src/main.ts"),
      ...(name === "server" && { "pdf-worker": join(from, "src/pdf-worker.ts") }),
    },
    platform: "node",
    external: (id) =>
      id === "electron" || COPIED.some((one) => id === one || id.startsWith(`${one}/`)),
  });
  await build.write({ dir: join(stage, "packages", name, "src"), format: "esm" });
  await build.close();
  cpSync(join(from, "package.json"), join(stage, "packages", name, "package.json"));
}

if (!existsSync(join(root, "packages/web/dist/index.html"))) {
  throw new Error("Build the web app first: pnpm --filter @rightthere/web build");
}
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const { version } = manifest(join(root, "packages/desktop"));
await Promise.all([bundle("desktop"), bundle("server")]);
for (const path of [
  "LICENSE",
  "NOTICE",
  "packages/desktop/icons",
  "packages/desktop/src/preload.cjs",
  "packages/desktop/src/splash.html",
  "packages/server/drizzle",
  "packages/server/src/apps-mac.js",
  "packages/server/src/apps-windows.cs",
  "packages/server/src/apps-windows.ps1",
  "packages/server/src/hands-mac.js",
  "packages/server/src/hands-windows.cs",
  "packages/server/src/hands-windows.ps1",
  "packages/web/dist",
]) {
  cpSync(join(root, path), join(stage, path), { recursive: true });
}
for (const name of COPIED) copyPackage(name, join(root, "packages/server"));
writeThirdPartyLicences(root, join(stage, "packages/web/dist/licenses/third-party.txt"));
writeFileSync(
  join(stage, "package.json"),
  JSON.stringify({
    name: "rightthere",
    productName: "RightThere",
    version,
    description: "Your personal AI teammate",
    author: "RightThere",
    license: "Apache-2.0",
    type: "module",
    main: "packages/desktop/src/main.js",
  }),
);

const [folder = ""] = await packager({
  dir: stage,
  out,
  name: "RightThere",
  appBundleId: "app.rightthere.desktop",
  electronVersion: manifest(
    dirname(createRequire(import.meta.url).resolve("electron/package.json")),
  ).version,
  icon: join(icons, "icon"),
  prune: false,
  // The speech library and its DLLs, and the files for Python, cannot load from inside an archive.
  asar: false,
  overwrite: true,
  win32metadata: { CompanyName: "RightThere", FileDescription: "RightThere" },
  extendInfo: {
    NSAppleEventsUsageDescription:
      "RightThere uses the apps that you allow for your bots, after you approve each action.",
    NSCameraUsageDescription: "You take a photo to send to your bots.",
    NSMicrophoneUsageDescription: "Your bots hear you during a call.",
    NSAudioCaptureUsageDescription: "A bot writes notes of a meeting when you ask it to listen.",
  },
});
console.log(`App: ${folder}`);

// Without this, any program could run its own code as RightThere, with what the owner allowed it:
// by asking the app to be plain Node, or to open a debugger.
await flipFuses(join(folder, process.platform === "darwin" ? "RightThere.app" : "RightThere.exe"), {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
});

if (process.platform === "darwin") {
  // The window that opens from the disk image: drag the app onto the Applications folder.
  const { createDMG } = await import("electron-installer-dmg");
  const app = join(folder, "RightThere.app");
  // One signature over the whole bundle, put on after the last change to it, is what keeps Apple
  // silicon from calling the app damaged. macOS ties what the owner allowed to who signed: with a
  // certificate that lasts over updates, and with the ad-hoc "-" every build asks again.
  const identity = process.env.RIGHTTHERE_SIGN_AS || "-";
  execFileSync("codesign", ["--force", "--deep", "--sign", identity, app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], {
    stdio: "inherit",
  });
  await createDMG({
    appPath: app,
    name: `RightThere-${version}-${process.arch}`,
    title: "RightThere",
    out,
    overwrite: true,
    background: join(icons, "dmg.png"),
    icon: join(icons, "icon.icns"),
    iconSize: 112,
    // The places where the background picture has room for them.
    contents: [
      { x: 182, y: 270, type: "file", path: app },
      { x: 476, y: 270, type: "link", path: "/Applications" },
      {
        x: 329,
        y: 455,
        type: "file",
        path: join(import.meta.dirname, "READ ME - How to Open.txt"),
      },
    ],
  });
}

if (process.platform === "win32") {
  await createWindowsInstaller({
    appDirectory: folder,
    outputDirectory: join(out, "installer"),
    exe: "RightThere.exe",
    setupExe: `RightThere-${version}-setup.exe`,
    setupIcon: join(icons, "icon.ico"),
    // The icon of the shortcuts and of the list of installed programs. Without it: Electron's own.
    // A published installer needs a public address: see docs/release.md.
    iconUrl: process.env.ICON_URL ?? pathToFileURL(join(icons, "icon.ico")).href,
    noMsi: true,
  });
  console.log(`Installer: ${join(out, "installer")}`);
}

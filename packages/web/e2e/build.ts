import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { TestProject } from "vitest/node";
import { writeVoice } from "./voice.ts";

export const VOICE_FILE = "voice.wav";

declare module "vitest" {
  interface ProvidedContext {
    webDir: string;
  }
}

/** Builds the app into a folder of its own, so `dist` and whoever uses it are left alone. */
export default async function build(project: TestProject) {
  const outDir = await mkdtemp(join(tmpdir(), "rightthere-e2e-"));
  const web = join(import.meta.dirname, "..");
  const vite = createRequire(join(web, "package.json")).resolve("vite/package.json");
  const remove = () => rm(outDir, { recursive: true, force: true });
  await promisify(execFile)(
    process.execPath,
    [join(dirname(vite), "bin/vite.js"), "build", "--outDir", outDir, "--logLevel", "error"],
    { cwd: web, timeout: 120_000, env: { ...process.env, NODE_ENV: "production" } },
  ).catch(async (error) => {
    await remove();
    throw error;
  });
  writeVoice(join(outDir, VOICE_FILE));
  project.provide("webDir", outDir);
  return remove;
}

import { join } from "node:path";
import { defineConfig } from "vitest/config";

/** `pnpm e2e`: the real server and the built app in a real browser, with scripted replies. */
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.e2e.ts"],
    globalSetup: join(import.meta.dirname, "build.ts"),
    // One server and one browser at a time, so that a slow machine changes nothing.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});

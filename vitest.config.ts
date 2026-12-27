import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The database tests write thousands of rows, and a Windows runner in CI needs more than 5 s.
    testTimeout: 30_000,
    include: [".claude/hooks/*.test.ts", "packages/*/test/**/*.test.ts"],
  },
});

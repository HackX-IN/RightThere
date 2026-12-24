import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [".claude/hooks/*.test.ts", "packages/*/test/**/*.test.ts", "spikes/**/*.test.ts"],
  },
});

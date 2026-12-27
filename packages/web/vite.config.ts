import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Leaves a small copy next to each file, for owners who open their own server over the internet. */
const compress: Plugin = {
  name: "compress",
  apply: "build",
  writeBundle({ dir = "" }, files) {
    if (this.meta.watchMode) return;
    for (const file of Object.values(files)) {
      if (!/\.(js|css)$/.test(file.fileName)) continue;
      const content = file.type === "chunk" ? file.code : file.source;
      writeFileSync(join(dir, `${file.fileName}.br`), brotliCompressSync(content));
    }
  },
};

/** Tells two installs of one version apart. Empty where there is no repository. */
function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export default defineConfig({
  define: {
    __VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version),
    __BUILD__: JSON.stringify(commit()),
    __BUILT_AT__: JSON.stringify(Date.now()),
    __NOTICE__: JSON.stringify(readFileSync("../../NOTICE", "utf8")),
  },
  plugins: [react(), tailwindcss(), compress],
  // The content policy allows fonts from our own files only, not from inside the stylesheet.
  build: {
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: ["index.html"],
      output: {
        // Shared files may end up needing each other. Without this, React could be used too early.
        strictExecutionOrder: true,
        // The name of a shared file would otherwise list every part that uses it.
        chunkFileNames: ({ name }) =>
          `assets/${name.startsWith("shared") ? "shared" : "[name]"}-[hash].js`,
        codeSplitting: {
          groups: [
            // Stays the same when only our own code changes, so a browser can keep it.
            {
              name: "react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 1,
            },
            // What several parts use, without a file of its own for every icon.
            {
              name: "shared",
              minShareCount: 2,
              entriesAware: true,
              entriesAwareMergeThreshold: 8_000,
            },
          ],
        },
      },
    },
  },
});

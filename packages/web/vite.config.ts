import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  define: {
    __VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version),
    __NOTICE__: JSON.stringify(readFileSync("../../NOTICE", "utf8")),
  },
  plugins: [react(), tailwindcss()],
  // The content policy allows fonts from our own files only, not from inside the stylesheet.
  build: {
    assetsInlineLimit: 0,
    // The second page is the voice call that opens inside Telegram.
    rolldownOptions: { input: ["index.html", "call.html"] },
  },
});

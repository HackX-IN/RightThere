import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The content policy allows fonts from our own files only, not from inside the stylesheet.
  build: { assetsInlineLimit: 0 },
});

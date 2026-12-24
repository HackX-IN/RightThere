import { mergeConfig } from "vite";
import base from "../vite.config.ts";

export default mergeConfig(base, {
  build: { emptyOutDir: false, rolldownOptions: { input: "test/peekers.html" } },
});

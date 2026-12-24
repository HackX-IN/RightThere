/**
 * Checks the code runner and a bot's browser with the real installed browser and the real internet:
 * `node packages/server/test/browser-live.ts`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserTools } from "../src/browser.ts";
import { CodeRunner } from "../src/code-runner.ts";

const show = (name: string, text: string) => console.log(`\n== ${name}\n${text.slice(0, 700)}`);
const code = new CodeRunner(8000);
const run = async (language: string, text: string) =>
  (await code.call("run", { language, code: text })).text;
show("python", await run("python", "import statistics\nprint(statistics.mean([1,2,6]))\n2**100"));
show("javascript", await run("javascript", "console.log([1,2,3].map(x=>x*2)); return 'done'"));
show("error", await run("python", "1/0"));
show(
  "network",
  await run(
    "javascript",
    "return await fetch('https://example.com').then(()=>'LEAK',()=>'blocked')",
  ),
);
show(
  "node",
  await run(
    "python",
    "import js\nprint(hasattr(js,'process') and bool(js.process))\nopen('/etc/passwd').read()",
  ),
);
show("endless", await run("javascript", "while(true){}"));
await code.close();

const dir = mkdtempSync(join(tmpdir(), "rightthere-browser-"));
const browser = new BrowserTools(dir, true);
const use = async (tool: string, input: Record<string, unknown>) => {
  try {
    return (await browser.call(tool, input, undefined, "bot")).text;
  } catch (error) {
    return `REFUSED: ${error instanceof Error ? error.message : error}`;
  }
};
const page = await use("open", { address: "https://example.com" });
show("open", page);
const link = /link "[^"]*" \[ref=(e\d+)\]/.exec(page)?.[1] ?? "e0";
show(
  "wrong text",
  await use("click", { page: "https://example.com/", ref: link, text: "Pay now" }),
);
show("wrong page", await use("click", { page: "https://example.org/", ref: link, text: "x" }));
show("follow", await use("follow", { ref: link }));
show("local", await use("open", { address: "http://127.0.0.1:8799/" }));
show("file", await use("open", { address: "file:///C:/Windows/win.ini" }));
show("search", await use("search", { query: "playwright aria snapshot" }));
await browser.close();
rmSync(dir, { recursive: true, force: true });

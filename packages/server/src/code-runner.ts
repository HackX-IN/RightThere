import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Browser } from "playwright-core";
import { z } from "zod";
import { launchBrowser } from "./chrome.ts";
import type { CallResult, ToolSource } from "./tool-source.ts";

const RUN_MS = 60_000;
const MAX_OUTPUT = 20_000;
/** A name that can never exist, answered only from memory. */
const ORIGIN = "https://code.invalid";
const PYTHON_FILES = /^pyodide[\w.-]*\.(m?js|wasm|json)$|^python_stdlib\.zip$/;

const input = z.object({
  language: z.enum(["python", "javascript"]),
  code: z.string().max(100_000),
});

const POLICY =
  "default-src 'none'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'";

const WORKER = `
const lines = [];
const say = (...parts) => lines.push(parts.map((part) =>
  typeof part === "string" ? part : part instanceof Error ? String(part) : JSON.stringify(part) ?? String(part)).join(" "));
onmessage = async ({ data: { language, code } }) => {
  let failed = false;
  try {
    if (language === "python") {
      const { loadPyodide } = await import("${ORIGIN}/pyodide.mjs");
      const python = await loadPyodide({ indexURL: "${ORIGIN}/", stdout: say, stderr: say });
      const result = await python.runPythonAsync(code);
      if (result !== undefined && result !== null) say(String(result));
    } else {
      globalThis.console = { log: say, info: say, warn: say, error: say, debug: say };
      const AsyncFunction = (async () => {}).constructor;
      const result = await new AsyncFunction(code)();
      if (result !== undefined) say(result);
    }
  } catch (error) {
    failed = true;
    say(String(error?.message ?? error));
  }
  postMessage({ failed, text: lines.join("\\n") });
};`;

const PAGE_SCRIPT = `
globalThis.run = (job) => new Promise((resolve) => {
  const worker = new Worker("/worker.js", { type: "module" });
  worker.onmessage = ({ data }) => resolve(data);
  worker.onerror = (event) => resolve({ failed: true, text: event.message || "The code could not start." });
  worker.postMessage(job);
});`;

/**
 * Runs a bot's code inside a browser tab that has no network, no files and no sign-ins. The
 * browser's own sandbox keeps it away from the computer. Each run starts from nothing.
 */
export class CodeRunner implements ToolSource {
  readonly #runMs: number;
  #browser: Promise<Browser> | undefined;

  constructor(runMs = RUN_MS) {
    this.#runMs = runMs;
  }

  async list() {
    return [
      {
        name: "run",
        description:
          "Runs Python or JavaScript for calculations and for working with text or data you put into the code. It has the standard library only, no network, no files, and forgets everything afterwards. Print what you need to see.",
        inputSchema: z.toJSONSchema(input) as Record<string, unknown>,
        changes: false,
        safe: true,
      },
    ];
  }

  async call(
    _tool: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    const job = input.parse(args);
    signal?.throwIfAborted();
    this.#browser ??= launchBrowser({
      headless: true,
      // Nothing listens there. What is not answered below has nowhere to go.
      proxy: { server: "http://127.0.0.1:9", bypass: "<-loopback>" },
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    const starting = this.#browser;
    starting.catch(() => {
      this.#browser = undefined;
    });
    const browser = await starting;
    signal?.throwIfAborted();
    browser.once("disconnected", () => {
      if (this.#browser === starting) this.#browser = undefined;
    });
    const context = await browser.newContext({ acceptDownloads: false });
    const stop = () => void context.close().catch(() => {});
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    let timer: NodeJS.Timeout | undefined;
    try {
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        const file = url.origin === ORIGIN ? await sandboxFile(url.pathname) : undefined;
        await (file ? route.fulfill(file) : route.abort());
      });
      const page = await context.newPage();
      await page.goto(`${ORIGIN}/`);
      const late = new Promise<CallResult>((resolve) => {
        timer = setTimeout(
          () => resolve({ text: "The code took too long and was stopped.", isError: true }),
          this.#runMs,
        );
      });
      const done = page
        .evaluate((job) => (globalThis as unknown as Runner).run(job), job)
        .then(({ failed, text }) => ({ text: shorten(text), isError: failed }));
      done.catch(() => {});
      return await Promise.race([done, late]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      await context.close().catch(() => {});
    }
  }

  async close(): Promise<void> {
    const browser = await this.#browser?.catch(() => undefined);
    this.#browser = undefined;
    await browser?.close();
  }
}

interface Runner {
  run(job: z.infer<typeof input>): Promise<{ failed: boolean; text: string }>;
}

const shorten = (text: string) =>
  text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n[Cut]` : text || "(no output)";

async function sandboxFile(path: string) {
  const answer = (contentType: string, body: string | Buffer) => ({
    contentType,
    body,
    headers: { "content-security-policy": POLICY },
  });
  if (path === "/") {
    return answer("text/html", '<!doctype html><script src="/page.js"></script>');
  }
  if (path === "/page.js") return answer("text/javascript", PAGE_SCRIPT);
  if (path === "/worker.js") return answer("text/javascript", WORKER);
  const name = path.slice(1);
  if (!PYTHON_FILES.test(name)) return undefined;
  const folder = dirname(createRequire(import.meta.url).resolve("pyodide/package.json"));
  const type = name.endsWith(".wasm")
    ? "application/wasm"
    : /js$/.test(name)
      ? "text/javascript"
      : "application/octet-stream";
  return answer(type, await readFile(join(folder, name)));
}

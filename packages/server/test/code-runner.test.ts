import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser } from "../src/chrome.ts";
import { CodeRunner } from "../src/code-runner.ts";
import { NotStartedError } from "../src/tool-source.ts";

/** Tests run in the browser that people have. Any other failure to start one is a real failure. */
const installed = await launchBrowser({ headless: true }).then(
  (browser) => browser.close().then(() => true),
  (error) => {
    if (error instanceof NotStartedError) return false;
    throw error;
  },
);
const title = installed ? "the code sandbox" : "the code sandbox (needs Chrome or Edge)";

describe.skipIf(!installed)(title, { timeout: 60_000 }, () => {
  let runner: CodeRunner;
  const run = (language: string, code: string, signal?: AbortSignal) =>
    runner.call("run", { language, code }, signal);
  beforeAll(() => {
    runner = new CodeRunner();
  });
  afterAll(() => runner.close());

  it("gives back what JavaScript prints and returns", async () => {
    expect(await run("javascript", 'console.log("sum", { a: 1 }); return 2 + 3;')).toEqual({
      text: 'sum {"a":1}\n5',
      isError: false,
    });
    expect((await run("javascript", "")).text).toBe("(no output)");
  });

  it("gives back what Python prints and its last value", async () => {
    const code = "import statistics\nprint('mean', statistics.mean([1, 2, 6]))\n40 + 2";
    expect(await run("python", code)).toEqual({ text: "mean 3\n42", isError: false });
  });

  it("says what is wrong with the code", async () => {
    const js = await run("javascript", 'console.log("before"); null.x;');
    expect(js).toMatchObject({ isError: true, text: expect.stringContaining("before\n") });
    expect(js.text).toContain("null");
    const python = await run("python", "1 / 0");
    expect(python).toMatchObject({ isError: true });
    expect(python.text).toContain("ZeroDivisionError");
  });

  it("reaches no network, this computer included", async () => {
    const asked: string[] = [];
    const { createServer } = await import("node:http");
    const server = createServer((request, answer) => {
      asked.push(request.url ?? "");
      answer.setHeader("access-control-allow-origin", "*").end("open");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" ? address?.port : 0;
    try {
      const { text } = await run(
        "javascript",
        `const tries = [
          () => fetch("http://127.0.0.1:${port}/fetch").then((r) => r.text()),
          () => import("http://127.0.0.1:${port}/import"),
          () => new Promise((resolve, reject) => {
            const socket = new WebSocket("ws://127.0.0.1:${port}/socket");
            socket.onopen = resolve;
            socket.onerror = reject;
          }),
          () => importScripts("http://127.0.0.1:${port}/script"),
          () => fetch("https://code.invalid/../package.json").then((r) => r.text()),
        ];
        const results = [];
        for (const attempt of tries) {
          results.push(await attempt().then(() => "open", () => "blocked"));
        }
        return results.join();`.replace("await attempt()", "await (async () => attempt())()"),
      );
      expect(text).toBe("blocked,blocked,blocked,blocked,blocked");
      const python = `from js import fetch\nawait fetch("http://127.0.0.1:${port}/python")`;
      expect((await run("python", python)).isError).toBe(true);
      expect(asked).toEqual([]);
    } finally {
      server.close();
    }
  });

  it("stops code that never ends, and works afterwards", async () => {
    const short = new CodeRunner(1500);
    try {
      expect(await short.call("run", { language: "javascript", code: "for (;;) {}" })).toEqual({
        text: "The code took too long and was stopped.",
        isError: true,
      });
      const next = await short.call("run", { language: "javascript", code: "return 1" });
      expect(next.text).toBe("1");
    } finally {
      await short.close();
    }
  });

  it("keeps nothing from one run to the next", async () => {
    await run(
      "javascript",
      `globalThis.left = "here";
       const cache = await caches.open("x").catch(() => null);
       await cache?.put("/left", new Response("here")).catch(() => {});
       await new Promise((resolve) => {
         const open = indexedDB.open("left");
         open.onsuccess = open.onerror = resolve;
       });`,
    );
    const { text } = await run(
      "javascript",
      `return [typeof left, (await indexedDB.databases()).length,
        await caches.keys().then((keys) => keys.length, () => 0)].join();`,
    );
    expect(text).toBe("undefined,0,0");
  });

  it("stops at once when the reply is stopped, and works afterwards", async () => {
    const stop = new AbortController();
    const running = run("javascript", "await new Promise(() => {})", stop.signal);
    running.catch(() => {});
    setTimeout(() => stop.abort(), 500);
    const started = Date.now();
    await expect(running).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(10_000);
    expect((await run("javascript", "return 1")).text).toBe("1");
  });

  it("does not start when the reply was stopped before", async () => {
    await expect(run("javascript", "return 1", AbortSignal.abort())).rejects.toThrow(/abort/i);
  });

  it("runs behind the browser's own sandbox", async () => {
    const browser = await launchBrowser({ headless: true, args: ["--enable-automation"] });
    try {
      const session = await browser.newBrowserCDPSession();
      const { arguments: flags } = await session.send("Browser.getBrowserCommandLine");
      expect(flags.join(" ")).toContain("--headless");
      expect(flags.join(" ")).not.toMatch(/--no-sandbox|--disable-setuid-sandbox/);
    } finally {
      await browser.close();
    }
  });

  it("cuts a very long answer and refuses other languages", async () => {
    const { text } = await run("javascript", 'return "x".repeat(50_000)');
    expect(text.length).toBeLessThan(20_100);
    expect(text).toMatch(/\[Cut\]$/);
    await expect(run("bash", "ls")).rejects.toThrow();
  });
});

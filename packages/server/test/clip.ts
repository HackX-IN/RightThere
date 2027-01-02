// Records the clip on the download page: `pnpm --filter @rightthere/web build`, `node website/make.ts`, then
// `node packages/server/test/clip.ts`. The real server with empty data of its own, and a real answer from the
// Claude Code that is signed in on this computer, so it uses a little of that plan. Needs Chrome, ffmpeg and `cwebp`.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { launchBrowser } from "../src/chrome.ts";

const root = join(import.meta.dirname, "../../..");
const site = join(root, "website/dist");
const assets = join(root, "website/assets");
const temp = mkdtempSync(join(tmpdir(), "rightthere-clip-"));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const PORT = 8797;
const APP = `http://127.0.0.1:${PORT}`;
const FASTER = 3;
const QUESTION = "Look it up: Lisbon or Porto in May with two kids? Keep it short.";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const pages = createServer((request, answer) => {
  const file = resolve(join(site, new URL(request.url ?? "/", APP).pathname));
  try {
    if (!file.startsWith(site + sep)) throw new Error("outside");
    const body = readFileSync(file);
    answer.writeHead(200, { "content-type": TYPES[extname(file)] ?? "text/plain" }).end(body);
  } catch {
    answer.writeHead(404).end();
  }
});
await new Promise<void>((done) => pages.listen(0, "127.0.0.1", done));

// A key file keeps this away from the keychain of the computer.
writeFileSync(join(temp, "key"), randomBytes(32).toString("base64"), { mode: 0o600 });
const server = spawn(process.execPath, [join(root, "packages/server/src/main.ts")], {
  env: {
    ...process.env,
    RIGHTTHERE_DATA_DIR: join(temp, "data"),
    RIGHTTHERE_PORT: String(PORT),
    RIGHTTHERE_VAULT_KEY_FILE: join(temp, "key"),
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const browser = await launchBrowser({ headless: true, args: ["--mute-audio"] });
try {
  await new Promise<void>((done, fail) => {
    server.stdout.on("data", (text) => String(text).includes("is running") && done());
    server.once("exit", () => fail(new Error("The server ended.")));
    setTimeout(() => fail(new Error("The server did not start.")), 20_000).unref();
  });
  const key = readFileSync(join(temp, "data/access-token"), "utf8").trim();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    ...{ deviceScaleFactor: 1.5, colorScheme: "light", locale: "en-GB" },
  });
  context.setDefaultTimeout(15_000);
  await context.addInitScript(
    ([app = "", access = ""]) => {
      if (location.origin === app) localStorage.setItem("access-key", access);
      addEventListener("DOMContentLoaded", () => {
        const dot = document.createElement("div");
        dot.id = "clip-dot";
        const words = document.createElement("div");
        words.id = "clip-words";
        const style = document.createElement("style");
        style.textContent = `
          #clip-dot { position: fixed; z-index: 2147483647; left: -40px; top: -40px; width: 18px; height: 18px;
            margin: -9px; border: 2px solid #fff; border-radius: 50%; background: #2f6df6; pointer-events: none;
            box-shadow: 0 2px 8px rgb(0 0 0 / .35); transition: scale .15s }
          #clip-dot.down { scale: .7 }
          #clip-words { position: fixed; z-index: 2147483646; left: 50%; bottom: 28px; translate: -50% 0;
            padding: 11px 20px; border-radius: 99px; background: #111; color: #fff; font: 600 17px/1.3 Geist, system-ui;
            white-space: nowrap; pointer-events: none; box-shadow: 0 8px 30px rgb(0 0 0 / .3); transition: opacity .2s }
          #clip-words:empty { opacity: 0 }`;
        document.documentElement.append(style, dot, words);
        addEventListener(
          "mousemove",
          (event) => {
            dot.style.left = `${event.clientX}px`;
            dot.style.top = `${event.clientY}px`;
          },
          true,
        );
        addEventListener("mousedown", () => dot.classList.add("down"), true);
        addEventListener(
          "mouseup",
          () => setTimeout(() => dot.classList.remove("down"), 120),
          true,
        );
        // Which plan the owner pays for is nobody's business.
        new MutationObserver(() => {
          const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = all.nextNode(); node; node = all.nextNode()) {
            const text = node.nodeValue ?? "";
            const plain = text.replace(/(Signed in), [^.]* plan/, "$1");
            if (plain !== text) node.nodeValue = plain;
          }
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        // The Store is somewhere else. The clip goes on with the app.
        addEventListener("click", (event) => {
          if ((event.target as Element).closest?.("a[href^='https:']")) event.preventDefault();
        });
      });
    },
    [APP, key],
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(error.message));
  const say = (words: string, bottom = 28) =>
    page.evaluate(
      ([text, up]) => {
        const node = document.getElementById("clip-words");
        if (!node) return;
        node.textContent = String(text);
        node.style.bottom = `${up}px`;
      },
      [words, bottom] as const,
    );
  let at = { x: 900, y: 560 };
  const press = async (target: ReturnType<typeof page.locator>) => {
    const box = await target.boundingBox();
    if (!box) throw new Error("Nothing to press");
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    for (let step = 1; step <= 28; step++) {
      const part = step / 28;
      const eased = part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
      await page.mouse.move(at.x + (to.x - at.x) * eased, at.y + (to.y - at.y) * eased);
      await wait(20);
    }
    at = to;
    await wait(250);
    await page.mouse.down();
    await wait(90);
    await page.mouse.up();
  };

  const frames: { file: string; time: number }[] = [];
  const cast = await context.newCDPSession(page);
  cast.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(temp, `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, time: (metadata.timestamp ?? Date.now() / 1000) * 1000 });
    void cast.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });

  await page.goto(`http://127.0.0.1:${(pages.address() as AddressInfo).port}/download.html`);
  await page.evaluate(() => document.fonts.ready);
  await say("1. Get it from the Microsoft Store. It opens without a warning.");
  await page.mouse.move(at.x, at.y);
  await cast.send("Page.startScreencast", {
    ...{ format: "jpeg", quality: 95, maxWidth: 1920, maxHeight: 1080 },
  });
  await wait(1_600);
  await press(page.getByRole("link", { name: "Open" }).first());
  await wait(500);

  await page.goto(APP);
  const first = page.getByRole("button", { name: "Create your first bot" });
  await first.waitFor();
  await say("2. It uses the AI plan you already have");
  await page.mouse.move(at.x, at.y);
  await page.getByText("Ready").first().waitFor();
  await wait(2_200);
  await press(first);
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await dialog.waitFor();
  await say("3. Pick a first bot");
  const create = dialog.getByRole("button", { name: "Create", exact: true });
  await wait(1_200);
  await press(dialog.getByRole("button", { name: "Writes and edits" }));
  await wait(900);
  await press(dialog.getByRole("button", { name: "Finds things out" }));
  await wait(900);
  await press(create);

  const box = page.getByRole("combobox").first();
  await box.waitFor();
  await say("4. Ask for something");
  await wait(900);
  await press(box);
  await page.keyboard.type(QUESTION, { delay: 42 });
  await wait(600);
  await say("");
  await page.keyboard.press("Enter");
  const asked = Date.now();
  await page.evaluate(() => document.getElementById("clip-dot")?.remove());
  await wait(600);
  await say(`The wait is shown ${FASTER} times faster`, 110);
  // The button to copy comes with the whole answer. The owner's own message has one too.
  const copies = page.getByRole("button", { name: /^Copy/ });
  const before = await copies.count();
  await page.waitForFunction(
    ([count]) =>
      [...document.querySelectorAll("button")].filter((one) =>
        /^Copy/.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
      ).length > Number(count),
    [before],
    { timeout: 150_000, polling: 100 },
  );
  const answered = Date.now();
  await say("");
  await wait(6_000);
  const ended = Date.now();
  await cast.send("Page.stopScreencast");
  await page.screenshot({ path: join(temp, "end.png") });

  // Each picture stays until the next one, and the wait for the answer runs faster.
  const clock = (time: number) =>
    Math.min(time, asked) +
    Math.max(0, Math.min(time, answered) - asked) / FASTER +
    Math.max(0, time - answered);
  const list = frames.map(({ file, time }, index) => {
    const next = frames[index + 1]?.time ?? ended;
    return `file '${file}'\nduration ${(Math.max(1, clock(next) - clock(time)) / 1000).toFixed(4)}`;
  });
  writeFileSync(join(temp, "list.txt"), `${list.join("\n")}\nfile '${frames.at(-1)?.file}'\n`);
  const clip = join(assets, "first-bot.mp4");
  const ffmpeg = (...args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { timeout: 90_000 });
  ffmpeg(
    ...["-f", "concat", "-safe", "0", "-i", join(temp, "list.txt"), "-an"],
    ...["-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p"],
    ...["-c:v", "libx264", "-preset", "slow", "-crf", "22", "-movflags", "+faststart", clip],
  );
  execFileSync(
    "cwebp",
    ["-quiet", "-q", "86", join(temp, "end.png"), "-o", join(assets, "first-bot.webp")],
    { timeout: 30_000 },
  );
  console.log(
    `${frames.length} pictures, ${((clock(ended) - clock(frames[0]?.time ?? 0)) / 1000).toFixed(1)} s`,
  );
  console.log(`The answer took ${((answered - asked) / 1000).toFixed(1)} s`);
} catch (error) {
  const shown = browser.contexts()[0]?.pages()[0];
  await shown?.screenshot({ path: join(tmpdir(), "rightthere-clip-failed.png") }).catch(() => {});
  throw error;
} finally {
  await browser.close();
  pages.close();
  const gone = new Promise((done) => server.once("exit", done));
  server.kill("SIGTERM");
  await Promise.race([gone, wait(5_000)]);
  rmSync(temp, { recursive: true, force: true });
}
process.exit();

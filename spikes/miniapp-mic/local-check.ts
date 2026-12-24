// Runs the microphone page in Chrome on this PC, with a fake microphone and a stand-in for Telegram.
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright-core";
import { WebSocket } from "ws";
import { createApp } from "./app.ts";
import { sign } from "./init-data.ts";

const ORIGIN = "https://miniapp.test";
const fields = new URLSearchParams({
  auth_date: String(Math.floor(Date.now() / 1000)),
  user: '{"id":1}',
});
fields.set("hash", sign(fields, "test-token").toString("hex"));

const server = createApp({
  botToken: "test-token",
  allowedUserId: 1,
  origin: ORIGIN,
  report: (line) => console.log(`PC: ${line}`),
}).listen(0, "127.0.0.1");
await once(server, "listening");
const { port } = server.address() as AddressInfo;

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--mute-audio"],
});
try {
  const page = await browser.newPage();
  await page.route("https://telegram.org/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Telegram={WebApp:{platform:"stand-in",version:"0",ready(){},initData:${JSON.stringify(fields.toString())}}}`,
    }),
  );
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const response = await fetch(`http://127.0.0.1:${port}${path}`);
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  // Browsers only allow a microphone on HTTPS, so the page's socket is carried to the local server.
  await page.routeWebSocket(`${ORIGIN.replace("https", "wss")}/audio`, (route) => {
    const upstream = new WebSocket(`ws://127.0.0.1:${port}/audio`, { origin: ORIGIN });
    const opened = once(upstream, "open");
    route.onMessage(async (message) => {
      await opened;
      upstream.send(message);
    });
    route.onClose(() => upstream.close());
    upstream.on("message", (data, isBinary) => route.send(isBinary ? (data as Buffer) : `${data}`));
  });
  await page.goto(`${ORIGIN}/`);
  await page.click("#start");
  await page.waitForFunction(
    () => /Done|Failed/.test(document.querySelector("#log")?.textContent ?? ""),
    undefined,
    { timeout: 30_000 },
  );
  const log = await page.locator("#log").innerText();
  console.log(log);
  process.exitCode = log.includes("Done.") ? 0 : 1;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}

import { once } from "node:events";
import { createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import { PublicProxy } from "../src/chrome.ts";

// The proxy refuses this computer, so the name is sent here behind its back.
vi.mock("../src/guarded-fetch.ts", async (original) => ({
  ...(await original<typeof import("../src/guarded-fetch.ts")>()),
  publicLookup: (_host: string, options: { all?: boolean }, done: (...found: unknown[]) => void) =>
    options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4),
}));

it("ends the onward request when the browser no longer wants the answer", async () => {
  const site = createServer((_request, answer: ServerResponse) => answer.write("first part"));
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  const { port } = site.address() as AddressInfo;
  const proxy = new PublicProxy();
  const address = new URL(await proxy.start());
  const arrived = once(site, "request");
  const asked = request({
    host: address.hostname,
    port: address.port,
    path: `http://site.example:${port}/`,
    headers: {
      "proxy-authorization": `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString("base64")}`,
    },
  });
  asked.on("error", () => {});
  asked.end();
  const [, answer] = (await arrived) as [unknown, ServerResponse];
  await once(asked, "response");
  const ended = once(answer, "close");
  asked.destroy();
  await ended;
  expect(answer.writableFinished).toBe(false);
  proxy.close();
  site.close();
});

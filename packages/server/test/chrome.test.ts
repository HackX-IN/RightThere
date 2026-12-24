import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PublicProxy } from "../src/chrome.ts";

const proxy = new PublicProxy();
const secret = createServer((_request, answer) => answer.end("private"));
let address: URL;
let port: number;

beforeAll(async () => {
  address = new URL(await proxy.start());
  await new Promise<void>((resolve) => secret.listen(0, "127.0.0.1", resolve));
  port = (secret.address() as AddressInfo).port;
});
afterAll(() => {
  proxy.close();
  secret.close();
});

function ask(method: string, path: string, password = proxy.password): Promise<number> {
  const auth = Buffer.from(`${proxy.username}:${password}`).toString("base64");
  return new Promise((resolve, reject) => {
    const asked = request({
      host: address.hostname,
      port: address.port,
      method,
      path,
      headers: { "proxy-authorization": `Basic ${auth}` },
    });
    asked.on("response", (reply) => resolve(reply.statusCode ?? 0));
    asked.on("connect", (reply, socket) => {
      socket.destroy();
      resolve(reply.statusCode ?? 0);
    });
    asked.on("error", reject);
    asked.end();
  });
}

it("keeps a bot's browser away from this computer and the home network", async () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]", "169.254.169.254", "192.168.1.1"]) {
    expect(await ask("CONNECT", `${host}:${port}`), host).toBe(403);
    expect(await ask("GET", `http://${host}:${port}/`), host).toBe(403);
  }
});

it("refuses a name that points to this computer", async () => {
  expect(await ask("CONNECT", `anything.localhost:${port}`)).toBe(502);
});

it("serves nobody but our own browser", async () => {
  expect(await ask("CONNECT", "example.com:443", "wrong")).toBe(407);
});

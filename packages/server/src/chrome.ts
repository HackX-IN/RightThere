import { randomBytes } from "node:crypto";
import { createServer, request, type Server } from "node:http";
import { type AddressInfo, connect, isIP } from "node:net";
import type { Duplex } from "node:stream";
import type { BrowserType } from "playwright-core";
import { isPublicAddress, publicLookup } from "./guarded-fetch.ts";
import { NotStartedError } from "./tool-source.ts";

/** Browsers that people already have. Nothing is downloaded. */
const CHANNELS = ["chrome", "msedge"] as const;

type Launch = Parameters<BrowserType["launch"]>[0];

/** Without this, Playwright turns off the wall between a page and the computer. */
const SANDBOX = { chromiumSandbox: true };

/** Starts the first browser that is installed, or the program named for a server without one. */
export async function withInstalledBrowser<T>(start: (options: Launch) => Promise<T>): Promise<T> {
  const executablePath = process.env.RIGHTTHERE_BROWSER;
  if (executablePath) return start({ ...SANDBOX, executablePath });
  for (const channel of CHANNELS) {
    try {
      return await start({ ...SANDBOX, channel });
    } catch (error) {
      if (!(error instanceof Error) || !/is not found at|not supported on/.test(error.message)) {
        throw error;
      }
    }
  }
  throw new NotStartedError("Install Google Chrome or Microsoft Edge first.");
}

/** Loaded on first use: it needs 50 MB of memory, and most people never open a bot's browser. */
export const browserEngine = async () => (await import("playwright-core")).chromium;

export const launchBrowser = async (options: Launch) => {
  const chromium = await browserEngine();
  return withInstalledBrowser((found) => chromium.launch({ ...options, ...found }));
};

/**
 * Everything a bot's browser loads goes through here, so a page cannot reach this computer or the
 * owner's network, not even with a name that points there. The checked address is the one used.
 */
export class PublicProxy {
  readonly username = "rightthere";
  readonly password = randomBytes(24).toString("base64url");
  readonly #server: Server;

  constructor() {
    const expected = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString("base64")}`;
    const allowed = (header: string | undefined) => header === expected;
    this.#server = createServer((incoming, answer) => {
      if (!allowed(incoming.headers["proxy-authorization"])) {
        return answer.writeHead(407, { "proxy-authenticate": "Basic" }).end();
      }
      const url = URL.parse(incoming.url ?? "");
      if (url?.protocol !== "http:" || !mayConnect(url.hostname))
        return answer.writeHead(403).end();
      const { "proxy-authorization": _, "proxy-connection": __, ...headers } = incoming.headers;
      const onward = request(
        url,
        { method: incoming.method, headers, lookup: publicLookup },
        (reply) => {
          answer.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(answer);
        },
      );
      onward.on("error", () =>
        answer.headersSent ? answer.destroy() : answer.writeHead(502).end(),
      );
      incoming.pipe(onward);
      // The browser went on to another page, so nobody waits for the rest.
      answer.on("close", () => onward.destroy());
    });
    this.#server.on("connect", (incoming, socket: Duplex, head) => {
      socket.on("error", () => {});
      if (!allowed(incoming.headers["proxy-authorization"])) {
        return socket.end('HTTP/1.1 407 Proxy\r\nProxy-Authenticate: Basic realm="r"\r\n\r\n');
      }
      const target = URL.parse(`http://${incoming.url}`);
      if (!target || !mayConnect(target.hostname))
        return socket.end("HTTP/1.1 403 Blocked\r\n\r\n");
      const host = target.hostname.replace(/^\[|\]$/g, "");
      const onward = connect({ host, port: Number(target.port || 80), lookup: publicLookup });
      onward.once("connect", () => {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        onward.write(head);
        onward.pipe(socket).pipe(onward);
      });
      onward.on("error", () => socket.end("HTTP/1.1 502 Unreachable\r\n\r\n"));
      socket.on("close", () => onward.destroy());
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
    this.#server.unref();
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  close(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }
}

/** Names are checked when they are looked up. Numbers never are, so they are checked here. */
function mayConnect(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return isIP(host) ? isPublicAddress(host) : host !== "localhost";
}

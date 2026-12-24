import { createHash, timingSafeEqual } from "node:crypto";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { router, type Services } from "./router.ts";

const MAX_BODY_BYTES = 257 * 1024 * 1024;

export interface AppOptions {
  services: Services;
  /** Every request must send this as a bearer token, also on this PC. */
  token: string;
  /** Host names the server answers to. Stops another website that points its own name here. */
  hosts: string[];
  /** Web pages that may call the server. Requests without an Origin are not from a web page. */
  origins: string[];
  /** Gets the kind of an unexpected error, never its content. */
  report?: (line: string) => void;
}

export function createApp(options: AppOptions): Hono {
  const { services, hosts, origins, report } = options;
  const expected = digest(options.token);
  const handler = new RPCHandler(router, {
    interceptors: [
      onError((error) => {
        const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
        if (code === "unknown" || code.startsWith("SQLITE")) report?.(`Request failed: ${code}`);
      }),
    ],
  });

  const app = new Hono();
  app.use(async (c, next) => {
    c.header("x-content-type-options", "nosniff");
    c.header("cache-control", "no-store");
    const origin = c.req.header("origin");
    if (!hosts.includes(c.req.header("host") ?? "") || (origin && !origins.includes(origin))) {
      return c.body(null, 403);
    }
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    if (!timingSafeEqual(digest(token), expected)) return c.body(null, 401);
    await next();
  });
  app.use(bodyLimit({ maxSize: MAX_BODY_BYTES }));
  app.use("/rpc/*", async (c, next) => {
    const { matched, response } = await handler.handle(c.req.raw, {
      prefix: "/rpc",
      context: services,
    });
    if (!matched) return next();
    return c.newResponse(response.body, response);
  });
  return app;
}

/** Equal lengths, so the comparison takes the same time for every wrong token. */
function digest(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}

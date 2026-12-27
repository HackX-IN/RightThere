import { createHash, timingSafeEqual } from "node:crypto";
import { serveStatic } from "@hono/node-server/serve-static";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { router } from "./router.ts";
import type { Services } from "./rpc.ts";
import { CALLBACK_PATH } from "./sign-in.ts";

const MAX_BODY_BYTES = 257 * 1024 * 1024;

// `frame-src` also stops a bot-made page from sending data out by moving its own frame elsewhere.
const APP_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** `sandbox` without `allow-same-origin` gives the page an origin of its own, even if opened directly. */
const VIEWER_POLICY = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "form-action 'none'",
  "base-uri 'none'",
  // The other rules do not cover video-call connections. Only some browsers know this one.
  "webrtc 'block'",
  "frame-ancestors 'self'",
].join("; ");

/** Waits for the app to hand over one page and shows it. The policy above stays in force for it. */
const VIEWER = `<!doctype html><meta charset="utf-8"><title>Preview</title><script>
addEventListener("message", (event) => {
  if (event.source !== parent || typeof event.data !== "string") return;
  document.open(); document.write(event.data); document.close();
}, { once: true });
</script>`;

export interface AppOptions {
  services: Services;
  /** Every API request must send this as a bearer token, also on this PC. */
  token: string;
  /** Host names the server answers to. Stops another website that points its own name here. */
  hosts: string[];
  /** Web pages that may call the server. Requests without an Origin are not from a web page. */
  origins: string[];
  /** Folder with the built web app. Without it, only the API answers. */
  webDir?: string;
  /** Gets the kind of an unexpected error, never its content. */
  report?: (line: string) => void;
}

const MAX_HOOK_BYTES = 64 * 1024;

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
    c.header("referrer-policy", "no-referrer");
    c.header("cache-control", "no-store");
    const origin = c.req.header("origin");
    if (!hosts.includes(c.req.header("host") ?? "") || (origin && !origins.includes(origin))) {
      return c.body(null, 403);
    }
    await next();
  });

  // Not a cookie: browsers share those between every local server, whatever its port.
  app.use("/rpc/*", async (c, next) => {
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    if (!timingSafeEqual(digest(token), expected)) return c.body(null, 401);
    await next();
  });
  // Programs call these, never web pages. The key in the address stands in for the access token.
  app.post("/hooks/:id/:key", bodyLimit({ maxSize: MAX_HOOK_BYTES }), async (c) => {
    if (c.req.header("origin")) return c.body(null, 403);
    const { id, key } = c.req.param();
    const status = services.triggers.fire(id, key, await c.req.text());
    return c.body(null, status);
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

  // The browser comes back here from another service, so there is no access key to check. The
  // random state in the address takes its place.
  app.get(CALLBACK_PATH, async (c) => {
    let text = "You are signed in. You can close this page.";
    try {
      await services.toolSettings.finishSignIn(new URL(c.req.url).searchParams);
    } catch {
      text = "The sign-in did not work. Close this page and try again in RightThere.";
    }
    c.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    return c.html(`<!doctype html><meta charset="utf-8"><title>RightThere</title><p>${text}</p>`);
  });

  app.get("/viewer", (c) => {
    c.header("content-security-policy", VIEWER_POLICY);
    return c.html(VIEWER);
  });
  if (options.webDir) {
    app.use(async (c, next) => {
      c.header("content-security-policy", APP_POLICY);
      await next();
    });
    app.get(
      "*",
      serveStatic({
        root: options.webDir,
        precompressed: true,
        // The build puts a fingerprint of the content in these names, so they can be kept for good.
        onFound: (_path, c) => {
          if (c.req.path.startsWith("/assets/")) {
            c.header("cache-control", "private, max-age=31536000, immutable");
          }
        },
      }),
    );
  }
  return app;
}

/** Equal lengths, so the comparison takes the same time for every wrong token. */
function digest(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}

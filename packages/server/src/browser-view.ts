import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { BrowserContext, CDPSession, Page } from "playwright-core";
import { type WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { type BrowserTools, visit, webAddress } from "./browser.ts";
import { type Allowed, isOwnPage, keepAlive, refuse } from "./socket.ts";
import { NotStartedError } from "./tool-source.ts";

export const BROWSER_PATH = "/browser";
const TICKET_MS = 30_000;
const HELLO_MS = 5_000;
const MAX_WAITING = 200;

const part = z.number().min(0).max(1);
const key = z.string().min(1).max(40);
const button = z.enum(["left", "middle", "right"]);
/** What the owner does in the picture. Places are parts of its width and height. */
const Input = z.discriminatedUnion("type", [
  z.object({ type: z.literal("open") }),
  z.object({ type: z.literal("control"), on: z.boolean() }),
  z.object({ type: z.literal("move"), x: part, y: part }),
  z.object({
    type: z.literal("down"),
    x: part,
    y: part,
    button,
    clicks: z.int().min(1).max(3),
  }),
  z.object({
    type: z.literal("up"),
    x: part,
    y: part,
    button,
    clicks: z.int().min(1).max(3),
  }),
  z.object({
    type: z.literal("wheel"),
    x: part,
    y: part,
    dx: z.number().min(-5000).max(5000),
    dy: z.number().min(-5000).max(5000),
  }),
  z.object({ type: z.literal("keydown"), key }),
  z.object({ type: z.literal("keyup"), key }),
  z.object({ type: z.literal("text"), text: z.string().min(1).max(10_000) }),
  z.object({ type: z.literal("go"), address: z.string().min(1).max(4000) }),
  z.object({ type: z.literal("back") }),
  z.object({ type: z.literal("forward") }),
  z.object({ type: z.literal("reload") }),
]);
type Input = z.infer<typeof Input>;

/**
 * Shows the browser of a bot inside the app, and lets the owner use it there, above all to sign in
 * to a site. What the owner types goes to the page and nowhere else: it is never logged or kept.
 */
export class BrowserViews {
  readonly #browser: BrowserTools;
  readonly #tickets = new Map<string, { botId: string; until: number }>();
  readonly #sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
  });

  constructor(browser: BrowserTools) {
    this.#browser = browser;
  }

  /** Lets the app open one view. The access key itself never goes into an address. */
  ticket(botId: string): string {
    const now = Date.now();
    for (const [old, { until }] of this.#tickets) if (until < now) this.#tickets.delete(old);
    const ticket = randomBytes(32).toString("base64url");
    this.#tickets.set(ticket, { botId, until: now + TICKET_MS });
    return ticket;
  }

  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, allowed: Allowed): void {
    if (!isOwnPage(request, BROWSER_PATH, allowed)) {
      refuse(socket);
      return;
    }
    this.#sockets.handleUpgrade(request, socket, head, (client) => this.#greet(client));
  }

  close(): void {
    for (const client of this.#sockets.clients) client.terminate();
    this.#sockets.close();
  }

  #greet(client: WebSocket): void {
    const timer = setTimeout(() => client.close(4401), HELLO_MS);
    client.on("error", () => client.terminate());
    client.once("close", () => clearTimeout(timer));
    keepAlive(client);
    client.once("message", (data, isBinary) => {
      clearTimeout(timer);
      const ticket = isBinary ? "" : String(data);
      const found = this.#tickets.get(ticket);
      this.#tickets.delete(ticket);
      if (!found || found.until < Date.now()) return client.close(4401);
      new View(this.#browser, client, found.botId);
    });
  }
}

class View {
  readonly #browser: BrowserTools;
  readonly #client: WebSocket;
  readonly #botId: string;
  #session: CDPSession | undefined;
  #page: Page | undefined;
  #release: (() => void) | undefined;
  #waiting = 0;
  /** One after the other, so that a key never overtakes the click before it. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(browser: BrowserTools, client: WebSocket, botId: string) {
    this.#browser = browser;
    this.#client = client;
    this.#botId = botId;
    const unwatch = browser.watch(botId);
    const changed = (id: string) => {
      if (id === botId) this.#next(() => this.#follow());
    };
    browser.changes.on("page", changed);
    client.once("close", () => {
      browser.changes.off("page", changed);
      unwatch();
      this.#release?.();
      this.#next(() => this.#stop());
    });
    client.on("message", (data, isBinary) => {
      const input = isBinary ? undefined : readInput(String(data));
      if (!input) return client.close(4400);
      // Whoever moves the mouse faster than the page follows loses moves, not clicks.
      if (this.#waiting > 5 && input.type === "move") return;
      if (this.#waiting > MAX_WAITING) return client.close(4429);
      this.#next(() => this.#do(input));
    });
    this.#next(() => this.#follow());
  }

  #next(work: () => Promise<void>): void {
    this.#waiting++;
    this.#queue = this.#queue
      .then(work)
      .catch((error) => {
        // Anything else is a page that went away while it was used.
        if (error instanceof NotStartedError) this.#send({ type: "problem", text: error.message });
      })
      .finally(() => {
        this.#waiting--;
      });
  }

  #send(message: Record<string, unknown>): void {
    if (this.#client.readyState === this.#client.OPEN) this.#client.send(JSON.stringify(message));
  }

  /** Shows the page that the bot is on, or says that its browser is closed. */
  async #follow(): Promise<void> {
    if (this.#client.readyState !== this.#client.OPEN) return;
    const page = await this.#browser.showing(this.#botId);
    if (page !== this.#page) {
      await this.#stop();
      this.#page = page;
      if (page) await this.#film(page);
    }
    if (!page) return this.#send({ type: "closed" });
    this.#send({
      type: "page",
      address: page.url() === "about:blank" ? "" : page.url(),
      title: await page.title().catch(() => ""),
      control: this.#release !== undefined,
    });
  }

  async #film(page: Page): Promise<void> {
    const session = await (page.context() as BrowserContext).newCDPSession(page);
    this.#session = session;
    const show = (data: string, done: () => void) => {
      if (this.#client.readyState !== this.#client.OPEN) return;
      // The next picture is asked for when this one has left, so a slow line never piles them up.
      this.#client.send(Buffer.from(data, "base64"), done);
    };
    session.on("Page.screencastFrame", ({ data, sessionId }) =>
      show(data, () => {
        session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      }),
    );
    // A page that stands still sends no picture by itself.
    const still = await page
      .screenshot({ type: "jpeg", quality: 75, timeout: 5000 })
      .catch(() => undefined);
    if (still) show(still.toString("base64"), () => {});
    await session.send("Page.startScreencast", { format: "jpeg", quality: 75 });
  }

  async #stop(): Promise<void> {
    const session = this.#session;
    this.#session = undefined;
    this.#page = undefined;
    await session?.detach().catch(() => {});
  }

  async #do(input: Input): Promise<void> {
    if (input.type === "open") {
      await this.#browser.start(this.#botId);
      return this.#follow();
    }
    if (input.type === "control") {
      if (input.on) this.#release ??= this.#browser.hold(this.#botId);
      else {
        this.#release?.();
        this.#release = undefined;
      }
      return this.#follow();
    }
    const page = this.#page;
    // Without the control, a view only looks.
    if (!page || !this.#release) return;
    this.#browser.used(this.#botId);
    if ("x" in input) {
      const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
      await page.mouse.move(input.x * width, input.y * height);
    }
    if (input.type === "down" || input.type === "up") {
      await page.mouse[input.type]({
        button: input.button,
        clickCount: input.clicks,
      });
    } else if (input.type === "wheel") await page.mouse.wheel(input.dx, input.dy);
    else if (input.type === "text") await page.keyboard.insertText(input.text);
    else if (input.type === "keyup") await page.keyboard.up(input.key);
    else if (input.type === "keydown") {
      // Letters that no key of an English keyboard makes are typed as text.
      await page.keyboard.down(input.key).catch(async () => {
        if ([...input.key].length === 1) await page.keyboard.insertText(input.key);
      });
    } else if (input.type === "go") {
      if ((await visit(page, webAddress(withScheme(input.address)))) === "file") {
        throw new NotStartedError("This address is a file. This view cannot show or save files.");
      }
    } else if (input.type === "back") await page.goBack({ timeout: 15_000, waitUntil: "commit" });
    else if (input.type === "forward") {
      await page.goForward({ timeout: 15_000, waitUntil: "commit" });
    } else if (input.type === "reload") {
      await page.reload({ timeout: 15_000, waitUntil: "commit" });
    }
  }
}

function readInput(text: string): Input | undefined {
  try {
    return Input.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

const withScheme = (address: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(address.trim()) && !/^[\w.-]+:\d+/.test(address.trim())
    ? address.trim()
    : `https://${address.trim()}`;

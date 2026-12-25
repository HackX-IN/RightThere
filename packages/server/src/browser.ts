import { EventEmitter } from "node:events";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FoundOnWeb } from "@rightthere/llm";
import type { BrowserContext, Locator, Page } from "playwright-core";
import { z } from "zod";
import { browserEngine, PublicProxy, withInstalledBrowser } from "./chrome.ts";
import { type CallResult, NotStartedError, type ToolSource } from "./tool-source.ts";

const IDLE_MS = 30 * 60_000;
const LOAD_MS = 30_000;
const ACT_MS = 10_000;
const MAX_PAGE_CHARS = 40_000;
const MAX_PARTS = 20;
const ONLY_OWNER =
  "Only the owner types passwords, codes and card details. Ask them to take over your browser in Live work, beside this chat.";
const CLOSED =
  "Your browser was closed before the page was ready. Tell the owner, and try again if they want.";
/**
 * Only for providers without a search of their own: it often finds little for a browser without a
 * window, and DuckDuckGo and Brave ask whether it is a person.
 */
const SEARCH = "https://www.bing.com/search?q=";

const ref = z.string().regex(/^(f\d+)?e\d+$/, "Use the ref from the page, such as e12.");
const page = z.string().max(4000);
const inputs = {
  search: z.object({ query: z.string().min(1).max(300) }),
  follow: z.object({
    ref: z.string().regex(/^(r\d+|(f\d+)?e\d+)$/, "Use the ref of the link, such as r1 or e12."),
  }),
  read: z.object({}),
  back: z.object({}),
  forward: z.object({}),
  reload: z.object({}),
  more: z.object({ part: z.int().min(2).max(MAX_PARTS) }),
  scroll: z.object({ to: z.enum(["down", "up", "top", "bottom"]) }),
  wait: z.object({ seconds: z.int().min(1).max(10) }),
  hover: z.object({ ref }),
  expand: z.object({ ref }),
  tabs: z.object({
    show: z.int().min(1).max(50).optional(),
    close: z.int().min(1).max(50).optional(),
  }),
  open: z.object({ address: z.string().max(4000) }),
  click: z.object({ page, ref, text: z.string().max(300) }),
  fill: z.object({ page, ref, field: z.string().max(300), text: z.string().max(10_000) }),
  press: z.object({
    page,
    ref,
    field: z.string().max(300),
    key: z.enum([
      "Enter",
      "Escape",
      "Tab",
      "Space",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
    ]),
  }),
};

const TOOLS: Record<keyof typeof inputs, { description: string; safe?: true; changes?: true }> = {
  search: {
    description:
      "Searches the web and returns what the pages say in short, with a ref for each page. Open the best one with follow when details matter.",
    safe: true,
  },
  follow: {
    description:
      "Opens a search result or a link of the current page, given by its ref, and returns the new page.",
    safe: true,
  },
  read: {
    description:
      "Returns the current page: its address, title and content. Things you can use have a ref.",
    safe: true,
  },
  back: { description: "Goes back to the page before and returns it.", safe: true },
  forward: { description: "Goes forward again after back, and returns that page.", safe: true },
  reload: { description: "Loads the current page again and returns it.", safe: true },
  more: {
    description:
      "Returns a later part of a long page. When a page ends with a note that it goes on, ask for part 2, then 3.",
    safe: true,
  },
  scroll: {
    description:
      "Scrolls the page and returns it. Use it when a page loads more while you scroll down.",
    safe: true,
  },
  wait: {
    description: "Waits some seconds and returns the page, for a page that is still loading.",
    safe: true,
  },
  hover: {
    description: "Holds the mouse over an element, which opens some menus, and returns the page.",
    safe: true,
  },
  expand: {
    description:
      "Opens or closes a menu, a tab or a folded part of the page, and returns the page. Needs no approval, so prefer it to click for these.",
    safe: true,
  },
  tabs: {
    description:
      "Lists the open tabs with their numbers. With show it goes to that tab, with close it closes that one.",
    safe: true,
  },
  open: {
    description:
      "Opens a web address that you write yourself. Prefer search and follow, which need no approval.",
  },
  click: {
    description:
      "Clicks a button or another element. Give the address of the page, the ref, and the element's exact text, so that the owner sees what is clicked.",
    changes: true,
  },
  fill: {
    description:
      "Types into a field or picks an option. Give the address of the page, the ref and the field's name. Passwords and card details are typed only by the owner.",
  },
  press: {
    description:
      "Presses a key in a field or on an element, such as Enter to send a search. Give the address of the page, the ref and the element's name.",
    changes: true,
  },
};

/** Searches on the plan of the bot's own provider. Undefined when that has no search. */
export type WebSearch = (
  botId: string,
  query: string,
  signal?: AbortSignal,
) => Promise<FoundOnWeb | undefined>;

/**
 * One browser per bot, with its own sign-ins. It has no window of its own: the owner watches it and
 * takes over inside the app. See `BrowserViews`.
 */
export class BrowserTools implements ToolSource {
  readonly #dir: string;
  /** Says "page" with the bot's id when its browser shows something else, opens or closes. */
  readonly changes = new EventEmitter().setMaxListeners(100);
  readonly #held = new Map<string, number>();
  readonly #open = new Map<string, Promise<BrowserContext>>();
  readonly #idle = new Map<string, NodeJS.Timeout>();
  /** The tab that each bot is on. */
  readonly #front = new Map<string, Page>();
  /** The addresses that each bot found last, so that it can open them without writing them itself. */
  readonly #found = new Map<string, string[]>();
  readonly #webSearch: WebSearch | undefined;
  #proxy: Promise<{ proxy: PublicProxy; server: string }> | undefined;

  constructor(dir: string, webSearch?: WebSearch) {
    this.#dir = dir;
    this.#webSearch = webSearch;
  }

  async list() {
    return Object.entries(TOOLS).map(([name, { description, safe, changes }]) => ({
      name,
      description,
      inputSchema: z.toJSONSchema(inputs[name as keyof typeof inputs]) as Record<string, unknown>,
      changes: changes ?? false,
      safe: safe ?? false,
    }));
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    botId?: string,
  ): Promise<CallResult> {
    if (!botId) throw new NotStartedError("No bot.");
    if (tool === "search") {
      const { query } = inputs.search.parse(input);
      const found = await this.#webSearch?.(botId, query, signal).catch(() => {
        signal?.throwIfAborted();
      });
      if (found?.pages.length) return { text: this.#results(botId, found) };
    }
    if (this.#held.has(botId)) {
      throw new NotStartedError(
        "The owner is using your browser right now. Ask them to hand it back when they are done.",
      );
    }
    try {
      return await this.#act(tool, input, botId);
    } catch (error) {
      // Reading changes nothing, so it never leaves the owner in doubt about what happened.
      const reads = tool in TOOLS && TOOLS[tool as keyof typeof TOOLS].safe;
      if (!reads || !(error instanceof Error) || !/has been closed/.test(error.message))
        throw error;
      throw new NotStartedError(CLOSED);
    }
  }

  #results(botId: string, { pages, summary }: FoundOnWeb): string {
    const shown = pages.flatMap(({ title, url }) => {
      const address = URL.parse(url);
      return address && /^https?:$/.test(address.protocol) ? [{ title, url: address.href }] : [];
    });
    this.#found.set(
      botId,
      shown.map(({ url }) => url),
    );
    const list = shown.map(({ title, url }, index) => `- [ref=r${index + 1}] ${title}: ${url}`);
    // The marks point at passages that are not here.
    const text = summary.replace(/\s*\(\[[\d\-, ]+\]\)/g, "").slice(0, MAX_PAGE_CHARS);
    return `${text}\n\nPages:\n${list.join("\n")}`;
  }

  async #act(tool: string, input: Record<string, unknown>, botId: string): Promise<CallResult> {
    const current = await this.#page(botId);
    if (tool === "search") {
      const { query } = inputs.search.parse(input);
      await visit(current, SEARCH + encodeURIComponent(query));
    } else if (tool === "open") {
      await visit(current, webAddress(inputs.open.parse(input).address));
    } else if (tool === "follow") {
      const wanted = inputs.follow.parse(input).ref;
      const address = wanted.startsWith("r")
        ? this.#found.get(botId)?.[Number(wanted.slice(1)) - 1]
        : await (await find(current, wanted)).evaluate((node) => {
            const found = (node as Element).closest("a[href]");
            return found ? (found as HTMLAnchorElement).href : "";
          });
      if (!address) throw new NotStartedError("This is not a link. Use click for it.");
      await visit(current, webAddress(unwrapped(address)));
    } else if (tool === "back") {
      await current.goBack({ timeout: LOAD_MS, waitUntil: "domcontentloaded" });
    } else if (tool === "forward") {
      await current.goForward({ timeout: LOAD_MS, waitUntil: "domcontentloaded" });
    } else if (tool === "reload") {
      // Not the reload of the browser: that would send a form a second time.
      await visit(current, webAddress(current.url()));
    } else if (tool === "more") {
      return { text: await describe(current, inputs.more.parse(input).part) };
    } else if (tool === "scroll") {
      await current.evaluate(scrollPage, inputs.scroll.parse(input).to);
      await current.waitForTimeout(900);
    } else if (tool === "wait") {
      await current.waitForTimeout(inputs.wait.parse(input).seconds * 1000);
    } else if (tool === "hover") {
      await (await find(current, inputs.hover.parse(input).ref)).hover({ timeout: ACT_MS });
      await current.waitForTimeout(400);
    } else if (tool === "expand") {
      const target = await find(current, inputs.expand.parse(input).ref);
      if (!(await target.evaluate(onlyUnfolds))) {
        throw new NotStartedError(
          "This may do more than open a part of the page. Use click for it.",
        );
      }
      await target.click({ timeout: ACT_MS });
      await current.waitForTimeout(500);
    } else if (tool === "tabs") {
      return { text: await this.#tabs(botId, current, inputs.tabs.parse(input)) };
    } else if (tool === "press") {
      const wanted = inputs.press.parse(input);
      const target = await find(current, wanted.ref, wanted.page);
      if (await target.evaluate(isPrivateField)) {
        throw new NotStartedError(ONLY_OWNER);
      }
      await checkField(target, wanted.field);
      await target.press(wanted.key, { timeout: ACT_MS });
      await current.waitForLoadState("domcontentloaded", { timeout: LOAD_MS }).catch(() => {});
      await current.waitForTimeout(800);
    } else if (tool === "click") {
      const wanted = inputs.click.parse(input);
      const target = await find(current, wanted.ref, wanted.page);
      const names = await target.evaluate(namesOf);
      if (!names.map(plain).includes(plain(wanted.text)) || !plain(wanted.text)) {
        throw new NotStartedError(`This element says "${names[0] ?? ""}", not "${wanted.text}".`);
      }
      await target.click({ timeout: ACT_MS });
      await current.waitForLoadState("domcontentloaded", { timeout: LOAD_MS }).catch(() => {});
      await current.waitForTimeout(800);
    } else if (tool === "fill") {
      const wanted = inputs.fill.parse(input);
      const target = await find(current, wanted.ref, wanted.page);
      if (await target.evaluate(isPrivateField)) {
        throw new NotStartedError(ONLY_OWNER);
      }
      await checkField(target, wanted.field);
      const isList = await target.evaluate((node) => node.nodeName === "SELECT");
      if (isList) await target.selectOption({ label: wanted.text }, { timeout: ACT_MS });
      else await target.fill(wanted.text, { timeout: ACT_MS });
    } else if (tool !== "read") {
      throw new NotStartedError("There is no such tool.");
    }
    return { text: await describe(await this.#page(botId)) };
  }

  async #tabs(
    botId: string,
    current: Page,
    { show, close }: { show?: number | undefined; close?: number | undefined },
  ): Promise<string> {
    const context = current.context();
    const tab = (number: number) => {
      const found = context.pages()[number - 1];
      if (!found) throw new NotStartedError("There is no tab with this number.");
      return found;
    };
    const shown = show === undefined ? undefined : tab(show);
    if (close !== undefined) {
      const gone = tab(close);
      if (context.pages().length === 1) throw new NotStartedError("This is the only tab.");
      await gone.close();
    }
    if (shown && !shown.isClosed()) {
      this.#front.set(botId, shown);
      this.changes.emit("page", botId);
      return describe(shown);
    }
    const now = await this.#page(botId);
    const lines = await Promise.all(
      context.pages().map(async (one, index) => {
        const title = await one.title().catch(() => "");
        return `${index + 1}. ${title}: ${one.url()}${one === now ? " (you are here)" : ""}`;
      }),
    );
    return `Tabs:\n${lines.join("\n")}`;
  }

  /** The chosen tab, or the newest one when that is closed. */
  #shown(botId: string, context: BrowserContext): Page | undefined {
    const front = this.#front.get(botId);
    return front && !front.isClosed() && front.context() === context
      ? front
      : context.pages().at(-1);
  }

  /** Opens a bot's browser, so that the owner can sign in to a site there. */
  async start(botId: string): Promise<void> {
    await this.#page(botId);
  }

  /** The page that a bot is on. Nothing is opened for it. */
  async showing(botId: string): Promise<Page | undefined> {
    const context = await this.#open.get(botId)?.catch(() => undefined);
    return context && this.#shown(botId, context);
  }

  /** While the owner holds it, the bot keeps its hands off. Returns what gives it back. */
  hold(botId: string): () => void {
    this.#held.set(botId, (this.#held.get(botId) ?? 0) + 1);
    let isHeld = true;
    return () => {
      if (!isHeld) return;
      isHeld = false;
      const left = (this.#held.get(botId) ?? 1) - 1;
      if (left > 0) this.#held.set(botId, left);
      else this.#held.delete(botId);
    };
  }

  /** Someone is busy with it, so it does not close yet. */
  used(botId: string): void {
    this.#idle.get(botId)?.refresh();
  }

  /** Deletes what the browsers of deleted bots saved, above all their sign-ins to sites. */
  async keepOnly(botIds: string[]): Promise<void> {
    for (const name of await readdir(this.#dir).catch(() => [])) {
      if (botIds.includes(name)) continue;
      clearTimeout(this.#idle.get(name));
      this.#idle.delete(name);
      const context = await this.#open.get(name)?.catch(() => undefined);
      await context?.close().catch(() => {});
      // Windows lets go of the files a moment after the browser has closed.
      await rm(join(this.#dir, name), { recursive: true, force: true, maxRetries: 10 });
    }
  }

  async close(): Promise<void> {
    const open = [...this.#open.values()];
    this.#open.clear();
    for (const timer of this.#idle.values()) clearTimeout(timer);
    this.#idle.clear();
    await Promise.all(open.map(async (one) => (await one.catch(() => undefined))?.close()));
    (await this.#proxy)?.proxy.close();
    this.#proxy = undefined;
  }

  async #page(botId: string): Promise<Page> {
    let context = this.#open.get(botId);
    if (!context) {
      context = this.#launch(botId);
      this.#open.set(botId, context);
      const changed = () => this.changes.emit("page", botId);
      const forget = () => {
        this.#open.delete(botId);
        this.#front.delete(botId);
        changed();
      };
      const watch = (page: Page) => {
        page.on("framenavigated", (frame) => {
          if (frame === page.mainFrame()) changed();
        });
        page.on("load", changed);
        page.once("close", changed);
        changed();
      };
      context.then((ready) => {
        ready.once("close", forget);
        ready.on("page", (page) => {
          // What a click opens in a new tab is what the bot wanted to see.
          this.#front.set(botId, page);
          watch(page);
        });
        ready.pages().forEach(watch);
      }, forget);
    }
    clearTimeout(this.#idle.get(botId));
    const idle = setTimeout(() => {
      // A browser that never started has nothing to close.
      context.then((ready) => ready.close()).catch(() => {});
    }, IDLE_MS);
    idle.unref();
    this.#idle.set(botId, idle);
    const ready = await context;
    // The owner may have closed the last one.
    return this.#shown(botId, ready) ?? ready.newPage();
  }

  async #launch(botId: string): Promise<BrowserContext> {
    this.#proxy ??= (async () => {
      const proxy = new PublicProxy();
      return { proxy, server: await proxy.start() };
    })();
    const { proxy, server } = await this.#proxy;
    const chromium = await browserEngine();
    return withInstalledBrowser((found) =>
      chromium.launchPersistentContext(join(this.#dir, botId), {
        ...found,
        headless: true,
        acceptDownloads: false,
        viewport: { width: 1280, height: 860 },
        proxy: {
          server,
          // Chrome would otherwise go around the proxy for this computer itself.
          bypass: "<-loopback>",
          username: proxy.username,
          password: proxy.password,
        },
        args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--disable-quic"],
      }),
    );
  }
}

export async function visit(current: Page, address: string): Promise<void> {
  try {
    await current.goto(address, { timeout: LOAD_MS, waitUntil: "domcontentloaded" });
  } catch (error) {
    if (current.isClosed() || /closed/i.test(String(error))) throw new NotStartedError(CLOSED);
    // Chrome shows its error page a moment later, which would break off the next visit.
    await current
      .waitForURL(/^chrome-error:/, { timeout: 1000, waitUntil: "commit" })
      .catch(() => {});
    throw new NotStartedError("This page did not load. It may not exist or not allow visitors.");
  }
  await current.waitForLoadState("load", { timeout: 5000 }).catch(() => {});
}

export function webAddress(text: string): string {
  const url = URL.parse(text);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new NotStartedError("Only http and https addresses can be opened.");
  }
  return url.href;
}

/** Search results point at the search engine, which then sends the visitor on. */
function unwrapped(address: string): string {
  const url = new URL(address);
  const target = url.hostname.endsWith("duckduckgo.com") && url.searchParams.get("uddg");
  return target || address;
}

/** The element the bot saw. After any change of page its ref means nothing any more. */
async function find(current: Page, id: string, address?: string): Promise<Locator> {
  if (address !== undefined && address !== current.url()) {
    throw new NotStartedError("The browser shows another page now. Read it first.");
  }
  const target = current.locator(`aria-ref=${id}`);
  if ((await target.count().catch(() => 0)) !== 1) {
    throw new NotStartedError("This element is gone. Read the page again.");
  }
  return target;
}

/** The owner approves the name of the field, so it has to be the one that gets the text. */
export async function checkField(target: Locator, field: string): Promise<void> {
  const names = await target.evaluate(namesOf);
  if (names.length === 0) names.push(NO_NAME);
  if (!names.map(plain).includes(plain(field))) {
    throw new NotStartedError(`This field is called "${names[0]}", not "${field}".`);
  }
}

async function describe(current: Page, part = 1): Promise<string> {
  const content = await current.ariaSnapshot({ mode: "ai", timeout: LOAD_MS });
  const parts = Math.min(MAX_PARTS, Math.max(1, Math.ceil(content.length / MAX_PAGE_CHARS)));
  if (part > parts) throw new NotStartedError(`This page has only ${parts} parts.`);
  const text = content.slice((part - 1) * MAX_PAGE_CHARS, part * MAX_PAGE_CHARS);
  const cut =
    part < parts
      ? `${text}\n[The page goes on. This is part ${part} of ${parts}. Use more for part ${part + 1}.]`
      : text;
  return `Address: ${current.url()}\nTitle: ${await current.title()}\n\n${cut}`;
}

const NO_NAME = "field without a name";
const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

// The functions below run in the page.
function scrollPage(to: "down" | "up" | "top" | "bottom"): void {
  const step = innerHeight * 0.85;
  if (to === "top") scrollTo(0, 0);
  else if (to === "bottom") scrollTo(0, document.documentElement.scrollHeight);
  else scrollBy(0, to === "down" ? step : -step);
}

/** Something that by its own words only shows or hides a part of the page, and sends no form. */
function onlyUnfolds(node: Element): boolean {
  if (node.closest("a[href]:not([href^='#'])")) return false;
  const button = node.closest("button, input");
  const type = (button as HTMLButtonElement | null)?.type;
  if (button && (button as HTMLButtonElement).form && type !== "button") return false;
  return (
    node.closest("summary") !== null ||
    node.getAttribute("role") === "tab" ||
    node.hasAttribute("aria-expanded") ||
    /^(true|menu|listbox|dialog|tree|grid)$/.test(node.getAttribute("aria-haspopup") ?? "")
  );
}

// These need the text as people see it, without hidden parts.
function namesOf(node: Element): string[] {
  const labels = "labels" in node ? [...((node as HTMLInputElement).labels ?? [])] : [];
  const labelled = (node.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  for (const id of labelled) {
    const label = document.getElementById(id);
    if (label) labels.push(label as HTMLLabelElement);
  }
  return [
    // The text of a list is all of its options.
    // biome-ignore lint/performance/useDomNodeTextContent: only what can be seen
    node.nodeName === "SELECT" ? null : (node as HTMLElement).innerText,
    node.getAttribute("aria-label"),
    "value" in node && /^(submit|button|reset)$/.test((node as HTMLInputElement).type)
      ? (node as HTMLInputElement).value
      : null,
    // biome-ignore lint/performance/useDomNodeTextContent: only what can be seen
    ...labels.map((label) => label.innerText),
    node.getAttribute("title"),
    node.getAttribute("placeholder"),
    node.querySelector("img[alt]")?.getAttribute("alt"),
  ].filter((text): text is string => Boolean(text?.trim()));
}

function isPrivateField(node: Element): boolean {
  const hints = ["autocomplete", "name", "id", "type"].map((key) => node.getAttribute(key) ?? "");
  return /password|passwd|one-time-code|\botp\b|^cc-|card.?(number|num|no)|cvc|cvv|iban/i.test(
    hints.join("\n"),
  );
}

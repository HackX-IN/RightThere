import { EventEmitter } from "node:events";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FoundOnWeb } from "@rightthere/llm";
import type { BrowserContext, Cookie, Locator, Page, Response } from "playwright-core";
import { z } from "zod";
import {
  type Fetched,
  type FileFetch,
  fetchFile,
  fileFetch,
  fileName,
  isPdf,
  pdfText,
  savedFiles,
  saveFile,
} from "./browser-files.ts";
import { browserEngine, PublicProxy, withInstalledBrowser } from "./chrome.ts";
import { type CallResult, NotStartedError, type ToolSource } from "./tool-source.ts";

/** A browser that nobody uses or watches gives its memory back. */
const IDLE_MS = 5 * 60_000;
/** Longer while the owner is asked: the page the bot wants to act on has to still be there. */
const ASKED_MS = 30 * 60_000;
/** Inside the bot's own folder, so it goes when the bot is deleted. */
const DOWNLOADS = "RightThere downloads";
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
  fill: z.object({
    page,
    ref,
    field: z.string().max(300),
    text: z.string().max(10_000),
  }),
  download: z.object({
    page,
    ref: ref.optional(),
    text: z.string().max(300).optional(),
  }),
  upload: z.object({
    page,
    ref,
    field: z.string().max(300),
    file: z.string().min(1).max(200),
  }),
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
  back: {
    description: "Goes back to the page before and returns it.",
    safe: true,
  },
  forward: {
    description: "Goes forward again after back, and returns that page.",
    safe: true,
  },
  reload: {
    description: "Loads the current page again and returns it.",
    safe: true,
  },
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
      "Opens or closes a menu, a tab or a folded part of the page, and returns the page. It asks the owner, unless they allowed it.",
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
  download: {
    description:
      "Saves a file into your download folder. For a link, give the address of the page, the ref and the link's exact text. For a file you are on, such as a PDF, give only its address as page.",
    changes: true,
  },
  upload: {
    description:
      "Puts a file from your download folder into a file field of a page. Give the address of the page, the ref, the field's name and the file's name as download returned it.",
    changes: true,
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

/** A file the bot is at. A browser cannot show one, so it is fetched and read beside the page. */
interface AtFile {
  page: Page;
  /** What the tab showed then: once that changes, the bot is no longer at the file. */
  at: string;
  address: string;
  text: string;
  /** The tab never left the page before, so "back" only has to forget the file. */
  stayed: boolean;
}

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
  readonly #visiting = new Map<string, Page>();
  readonly #idle = new Map<string, NodeJS.Timeout>();
  /** The tab that each bot is on. */
  readonly #front = new Map<string, Page>();
  /** The addresses that each bot found last, so that it can open them without writing them itself. */
  readonly #found = new Map<string, string[]>();
  readonly #webSearch: WebSearch | undefined;
  readonly #fetch: FileFetch;
  readonly #files = new Map<string, AtFile>();
  /** Actions that run and views that watch, per bot. */
  readonly #busy = new Map<string, number>();
  /** Bots whose next action waits for the owner. */
  readonly #asked = new Set<string>();
  readonly #closing = new Map<string, Promise<void>>();
  /** What a closed idle browser would forget: its sign-ins without an end date, and its page. */
  readonly #saved = new Map<string, { address: string; cookies: Cookie[] }>();
  #proxy: Promise<{ proxy: PublicProxy; server: string }> | undefined;

  constructor(dir: string, webSearch?: WebSearch, get: FileFetch = fileFetch) {
    this.#dir = dir;
    this.#webSearch = webSearch;
    this.#fetch = get;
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
    const done = this.watch(botId);
    this.#asked.delete(botId);
    try {
      return await this.#call(tool, input, signal, botId);
    } finally {
      done();
    }
  }

  refusal(tool: string, input: Record<string, unknown>, botId?: string): string | undefined {
    if (!botId) return undefined;
    if (tool === "upload") {
      const names = savedFiles(this.#folder(botId));
      if (!names.includes(String(input.file))) {
        return `There is no such file in your download folder. It has: ${names.join(", ") || "nothing"}.`;
      }
    }
    // The owner is about to be asked, so the browser waits longer than usual.
    this.#asked.add(botId);
    this.#arm(botId);
    return undefined;
  }

  async #call(
    tool: string,
    input: Record<string, unknown>,
    signal: AbortSignal | undefined,
    botId: string,
  ): Promise<CallResult> {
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
      return await this.#act(tool, input, botId, signal);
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

  async #act(
    tool: string,
    input: Record<string, unknown>,
    botId: string,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    const current = await this.#page(botId);
    const file = this.#fileAt(botId, current);
    if (!["read", "more", "wait", "scroll", "tabs", "download"].includes(tool)) {
      this.#files.delete(botId);
    }
    if (tool === "back" && file?.stayed) {
      return { text: await this.#describe(botId, current, 1, signal) };
    }
    if (tool === "search") {
      const { query } = inputs.search.parse(input);
      await visit(current, SEARCH + encodeURIComponent(query));
    } else if (tool === "open") {
      await this.#visit(botId, current, webAddress(inputs.open.parse(input).address), signal);
    } else if (tool === "follow") {
      const wanted = inputs.follow.parse(input).ref;
      const address = wanted.startsWith("r")
        ? this.#found.get(botId)?.[Number(wanted.slice(1)) - 1]
        : await (await find(current, wanted)).evaluate((node) => {
            const found = (node as Element).closest("a[href]");
            return found ? (found as HTMLAnchorElement).href : "";
          });
      if (!address) throw new NotStartedError("This is not a link. Use click for it.");
      await this.#visit(botId, current, webAddress(unwrapped(address)), signal);
    } else if (tool === "back") {
      await current.goBack({ timeout: LOAD_MS, waitUntil: "domcontentloaded" });
    } else if (tool === "forward") {
      await current.goForward({
        timeout: LOAD_MS,
        waitUntil: "domcontentloaded",
      });
    } else if (tool === "reload") {
      // Not the reload of the browser: that would send a form a second time.
      await visit(current, webAddress(current.url()));
    } else if (tool === "more") {
      const { part } = inputs.more.parse(input);
      return { text: await this.#describe(botId, current, part, signal) };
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
      return {
        text: await this.#tabs(botId, current, inputs.tabs.parse(input)),
      };
    } else if (tool === "download") {
      return {
        text: await this.#download(botId, current, inputs.download.parse(input), signal),
      };
    } else if (tool === "upload") {
      const wanted = inputs.upload.parse(input);
      const folder = this.#folder(botId);
      // Only a name that is in the folder: never a path from the model.
      if (!savedFiles(folder).includes(wanted.file)) {
        throw new NotStartedError("There is no such file in your download folder.");
      }
      const target = await find(current, wanted.ref, wanted.page);
      if (!(await target.evaluate(isFileField))) {
        throw new NotStartedError("This is not a file field.");
      }
      await checkField(target, wanted.field);
      await target.setInputFiles(join(folder, wanted.file), {
        timeout: ACT_MS,
      });
      await current.waitForTimeout(800);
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
    try {
      return { text: await this.#describe(botId, await this.#page(botId), 1, signal) };
    } catch (error) {
      if (tool === "read") throw error;
      // What was done is done. A page that cannot be shown must not read as "nothing happened".
      return {
        text: "It was done, but the page that came of it could not be read. Do not do it again: read the page or ask the owner.",
      };
    }
  }

  #folder(botId: string): string {
    return join(this.#dir, botId, DOWNLOADS);
  }

  #fileAt(botId: string, current: Page): AtFile | undefined {
    const file = this.#files.get(botId);
    return file && file.page === current && file.at === current.url() ? file : undefined;
  }

  async #visit(botId: string, current: Page, address: string, signal?: AbortSignal): Promise<void> {
    const kind = await visit(current, address);
    if (kind === "page") return;
    const stayed = kind === "file";
    await this.#openFile(botId, current, stayed ? address : current.url(), stayed, signal);
  }

  async #openFile(
    botId: string,
    current: Page,
    address: string,
    stayed: boolean,
    signal?: AbortSignal,
  ): Promise<AtFile> {
    const { bytes, type } = await this.#get(current, address, signal);
    const text = isPdf(bytes)
      ? await pdfText(bytes, MAX_PARTS * MAX_PAGE_CHARS, signal)
      : `This is a file (${type.replace(/[^\w.+/-]/g, "") || "unknown kind"}), not a page. Use download with this address as page to save it.`;
    const file = { page: current, at: current.url(), address, text, stayed };
    this.#files.set(botId, file);
    return file;
  }

  /** With the sign-ins that the browser would send to this address, and only those. */
  async #get(current: Page, address: string, signal?: AbortSignal): Promise<Fetched> {
    const cookies = await current.context().cookies(address);
    const agent = await current.evaluate(() => navigator.userAgent).catch(() => "");
    const headers: Record<string, string> = {};
    if (cookies.length) {
      headers.cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
    }
    if (agent) headers["user-agent"] = agent;
    return fetchFile(this.#fetch, address, headers, signal);
  }

  async #describe(
    botId: string,
    current: Page,
    part: number,
    signal?: AbortSignal,
  ): Promise<string> {
    let file = this.#fileAt(botId, current);
    if (!file) {
      // A click or the owner may have led to a PDF, which the browser shows without its words.
      const type = await current.evaluate(() => document.contentType).catch(() => "");
      if (type === "application/pdf") {
        file = await this.#openFile(botId, current, current.url(), false, signal);
      }
    }
    if (!file) return describe(current, part);
    return `Address: ${file.address}\n\n${cut(file.text, part)}`;
  }

  async #download(
    botId: string,
    current: Page,
    { page, ref, text }: { page: string; ref?: string | undefined; text?: string | undefined },
    signal?: AbortSignal,
  ): Promise<string> {
    let address: string;
    if (ref === undefined) {
      const file = this.#fileAt(botId, current);
      if (page !== file?.address && page !== current.url()) {
        throw new NotStartedError("The browser shows another page now. Read it first.");
      }
      address = webAddress(page);
    } else {
      const target = await find(current, ref, page);
      const names = await target.evaluate(namesOf);
      if (!plain(text ?? "") || !names.map(plain).includes(plain(text ?? ""))) {
        throw new NotStartedError(`This element says "${names[0] ?? ""}", not "${text ?? ""}".`);
      }
      const link = await target.evaluate((node) => {
        const found = (node as Element).closest("a[href]");
        return found ? (found as HTMLAnchorElement).href : "";
      });
      if (!link) throw new NotStartedError("Only a link to a file can be saved.");
      address = webAddress(link);
    }
    const { bytes, type, disposition } = await this.#get(current, address, signal);
    if (type === "text/html" && !/^\s*attachment/i.test(disposition)) {
      throw new NotStartedError("This is a page, not a file. It may want the owner to sign in.");
    }
    signal?.throwIfAborted();
    const name = await saveFile(this.#folder(botId), fileName(address, disposition), bytes);
    return `Saved as "${name}" (${Math.ceil(bytes.byteLength / 1024)} KB). Use upload with this name to put it into a page.`;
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

  /** While it is watched or acts, the browser stays open. Returns what ends that. */
  watch(botId: string): () => void {
    this.#busy.set(botId, (this.#busy.get(botId) ?? 0) + 1);
    let isWatched = true;
    return () => {
      if (!isWatched) return;
      isWatched = false;
      const left = (this.#busy.get(botId) ?? 1) - 1;
      if (left > 0) this.#busy.set(botId, left);
      else {
        this.#busy.delete(botId);
        this.#arm(botId);
      }
    };
  }

  /** Starts the wait anew, after which an unused browser closes. */
  #arm(botId: string): void {
    clearTimeout(this.#idle.get(botId));
    if (!this.#open.has(botId)) return;
    const idle = setTimeout(
      () => {
        if (!this.#busy.has(botId)) this.#rest(botId);
      },
      this.#asked.has(botId) ? ASKED_MS : IDLE_MS,
    );
    idle.unref();
    this.#idle.set(botId, idle);
  }

  /** Closes an idle browser. Its profile stays, and the next use opens it where it was. */
  #rest(botId: string): void {
    const context = this.#open.get(botId);
    if (!context) return;
    this.#open.delete(botId);
    this.#idle.delete(botId);
    this.#asked.delete(botId);
    this.#files.delete(botId);
    const closing = (async () => {
      // A browser that never started has nothing to close.
      const ready = await context.catch(() => undefined);
      if (!ready) return;
      try {
        const address = this.#shown(botId, ready)?.url() ?? "";
        const cookies = (await ready.cookies()).filter(({ expires }) => expires === -1);
        this.#saved.set(botId, { address, cookies });
      } catch {
        // Closed by itself in the meantime.
      }
      this.#front.delete(botId);
      await ready.close().catch(() => {});
    })().finally(() => this.#closing.delete(botId));
    this.#closing.set(botId, closing);
  }

  /** Shows a page that something else drives for the bot, such as a meeting, in its place. */
  visit(botId: string, page: Page | undefined): void {
    if (page) this.#visiting.set(botId, page);
    else this.#visiting.delete(botId);
    this.changes.emit("page", botId);
  }

  /** The page that a bot is on. Nothing is opened for it. */
  async showing(botId: string): Promise<Page | undefined> {
    const visiting = this.#visiting.get(botId);
    if (visiting && !visiting.isClosed()) return visiting;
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
      await this.#closing.get(name);
      this.#saved.delete(name);
      const context = await this.#open.get(name)?.catch(() => undefined);
      await context?.close().catch(() => {});
      // Windows lets go of the files a moment after the browser has closed.
      await rm(join(this.#dir, name), {
        recursive: true,
        force: true,
        maxRetries: 10,
      });
    }
  }

  async close(): Promise<void> {
    const open = [...this.#open.values()];
    this.#open.clear();
    for (const timer of this.#idle.values()) clearTimeout(timer);
    this.#idle.clear();
    this.#saved.clear();
    await Promise.all(this.#closing.values());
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
      const launched = context;
      const forget = () => {
        // The close of a browser that rested must not forget the one that came after it.
        if (this.#open.get(botId) !== launched) return changed();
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
    this.#arm(botId);
    const ready = await context;
    // The owner may have closed the last one.
    return this.#shown(botId, ready) ?? ready.newPage();
  }

  async #launch(botId: string): Promise<BrowserContext> {
    // The profile can be open only once.
    await this.#closing.get(botId);
    this.#proxy ??= (async () => {
      const proxy = new PublicProxy();
      return { proxy, server: await proxy.start() };
    })();
    const { proxy, server } = await this.#proxy;
    const chromium = await browserEngine();
    const context = await withInstalledBrowser((found) =>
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
    await this.#restore(botId, context);
    return context;
  }

  async #restore(botId: string, context: BrowserContext): Promise<void> {
    const saved = this.#saved.get(botId);
    if (!saved) return;
    this.#saved.delete(botId);
    if (saved.cookies.length) await context.addCookies(saved.cookies).catch(() => {});
    if (!/^https?:/.test(saved.address)) return;
    const first = context.pages()[0] ?? (await context.newPage());
    await visit(first, saved.address).catch(() => {});
  }
}

/** Says what is at the address: a page, a PDF that the tab shows, or a file that it cannot show. */
export async function visit(current: Page, address: string): Promise<"page" | "pdf" | "file"> {
  let response: Response | null | undefined;
  try {
    response = await current.goto(address, {
      timeout: LOAD_MS,
      waitUntil: "domcontentloaded",
    });
  } catch (error) {
    if (/Download is starting/i.test(String(error))) return "file";
    if (current.isClosed() || /closed/i.test(String(error))) throw new NotStartedError(CLOSED);
    // Chrome shows its error page a moment later, which would break off the next visit.
    await current
      .waitForURL(/^chrome-error:/, { timeout: 1000, waitUntil: "commit" })
      .catch(() => {});
    throw new NotStartedError("This page did not load. It may not exist or not allow visitors.");
  }
  await current.waitForLoadState("load", { timeout: 5000 }).catch(() => {});
  return response?.headers()["content-type"]?.includes("application/pdf") ? "pdf" : "page";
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
  const title = await current.title();
  const note = HUMAN_CHECK.test(title) ? `\n${ASKS_FOR_A_PERSON}` : "";
  return `Address: ${current.url()}\nTitle: ${title}${note}\n\n${cut(content, part)}`;
}

/** The titles that bot checks give their page. */
const HUMAN_CHECK =
  /^(just a moment|attention required|verify(ing)? (you are|that you are) (a )?human)/i;
const ASKS_FOR_A_PERSON =
  "This site asks for proof that a person is there. Say so to the owner: they can press Take over in Live work and do the check. Do not try to get past it yourself.";

/** One part of a long page or file. */
function cut(content: string, part: number): string {
  const parts = Math.min(MAX_PARTS, Math.max(1, Math.ceil(content.length / MAX_PAGE_CHARS)));
  if (part > parts) throw new NotStartedError(`This page has only ${parts} parts.`);
  const text = content.slice((part - 1) * MAX_PAGE_CHARS, part * MAX_PAGE_CHARS);
  return part < parts
    ? `${text}\n[The page goes on. This is part ${part} of ${parts}. Use more for part ${part + 1}.]`
    : text;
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

function isFileField(node: Element): boolean {
  return node.nodeName === "INPUT" && (node as HTMLInputElement).type === "file";
}

function isPrivateField(node: Element): boolean {
  const hints = ["autocomplete", "name", "id", "type"].map((key) => node.getAttribute(key) ?? "");
  return /password|passwd|one-time-code|\botp\b|^cc-|card.?(number|num|no)|cvc|cvv|iban/i.test(
    hints.join("\n"),
  );
}

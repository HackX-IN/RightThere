import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { browserEngine } from "./chrome.ts";
import { NotStartedError } from "./tool-source.ts";

const CHECK_MS = 45_000;
const SETTLE_MS = 6_000;

const SIGN_IN = "https://accounts.google.com/ServiceLogin?continue=https://myaccount.google.com/";
/** A page that only a signed-in account is left on. */
const HOME = "https://myaccount.google.com/";

const chromePaths = () =>
  process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter((root) => root !== undefined)
        .map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe"));

/**
 * The one Google account that every bot joins meetings with (decision 62). It is a browser profile of
 * its own. The owner signs in once, by hand, in an ordinary Chrome window: RightThere never sees the
 * password, and hides nothing when it joins.
 */
export class BotAccount {
  readonly #folder: string;
  /** Is there while the account is signed in, and holds its address. */
  readonly #mark: string;
  /** The owner has the sign-in window open, or what they did there is being looked at. */
  #signingIn = false;
  /** A bot is in a meeting with it. Chrome lets only one program at a time use a profile. */
  #inUse = false;

  constructor(dataDir: string) {
    this.#folder = join(dataDir, "meet-account");
    this.#mark = join(this.#folder, "signed-in");
  }

  signedIn(): boolean {
    return existsSync(this.#mark);
  }

  state() {
    const added = this.signedIn();
    return {
      signingIn: this.#signingIn,
      added,
      /** Its address, when Google's page showed one. */
      name: added ? readFileSync(this.#mark, "utf8").slice(0, 200) : "",
    };
  }

  #free(): void {
    if (this.#inUse) throw new NotStartedError("Your bot is in a meeting. Try again after it.");
  }

  /** Opens Chrome for the owner. What happened is looked at after they close it. */
  async signIn(): Promise<void> {
    if (this.#signingIn) return;
    this.#free();
    const chrome = chromePaths().find(existsSync);
    if (!chrome) throw new NotStartedError("Install Google Chrome first.");
    this.#signingIn = true;
    const done = () => {
      this.#signingIn = false;
    };
    try {
      await mkdir(this.#folder, { recursive: true });
      const child = spawn(
        chrome,
        [
          `--user-data-dir=${this.#folder}`,
          "--no-first-run",
          "--no-default-browser-check",
          SIGN_IN,
        ],
        { stdio: "ignore" },
      );
      child.once("error", done);
      child.once("exit", () => {
        void this.#check().finally(done);
      });
    } catch (error) {
      done();
      throw error;
    }
  }

  /** The sign-in no longer works. The settings then offer to add the account again. */
  async forget(): Promise<void> {
    await rm(this.#mark, { force: true });
  }

  /** Signs the account out, by removing its browser profile. */
  async remove(): Promise<void> {
    this.#free();
    if (this.#signingIn) throw new NotStartedError("Close the sign-in window first.");
    await rm(this.#folder, { recursive: true, force: true });
  }

  /** The bot's own browser, with what it is signed in to. One meeting at a time. */
  async open(args: string[]): Promise<BrowserContext> {
    this.#inUse = true;
    try {
      const context = await this.#launch(args);
      context.once("close", () => {
        this.#inUse = false;
      });
      return context;
    } catch (error) {
      this.#inUse = false;
      throw error;
    }
  }

  async #launch(args: string[]): Promise<BrowserContext> {
    const chromium = await browserEngine();
    return chromium.launchPersistentContext(this.#folder, {
      channel: "chrome",
      headless: true,
      locale: "en-US",
      acceptDownloads: false,
      args,
      // Playwright's stand-ins for the system's key store could not read what Chrome saved.
      ignoreDefaultArgs: ["--password-store=basic", "--use-mock-keychain"],
    });
  }

  async #check(): Promise<void> {
    const context = await this.open(["--window-position=-32000,-32000"]).catch(() => undefined);
    if (!context) return;
    try {
      const page = await context.newPage();
      await page.goto(HOME, { timeout: CHECK_MS });
      // A page that sends a stranger to its sign-in does so a moment after it has loaded.
      await page.waitForTimeout(SETTLE_MS);
      if (new URL(page.url()).host !== new URL(HOME).host) return await this.forget();
      await writeFile(this.#mark, await addressOn(page));
    } catch {
      // Without an answer nothing is known, so what was known stays.
    } finally {
      await context.close().catch(() => {});
    }
  }
}

/** Google writes whose page it is on the button of the account. */
async function addressOn(page: Page): Promise<string> {
  const labels = await page
    .locator('[aria-label*="@"]')
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label") ?? ""))
    .catch(() => []);
  return readAddress(labels);
}

export const readAddress = (labels: string[]): string =>
  labels.map((label) => /[^\s@()<>]+@[^\s@()<>]+\.[a-z]{2,}/i.exec(label)?.[0]).find(Boolean) ?? "";

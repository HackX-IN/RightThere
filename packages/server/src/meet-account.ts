import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserContext } from "playwright-core";
import { browserEngine } from "./chrome.ts";
import { NotStartedError } from "./tool-source.ts";

const CHECK_MS = 45_000;
const SIGN_IN = "https://accounts.google.com/ServiceLogin?continue=https://myaccount.google.com/";

const chromePaths = () =>
  process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter((root) => root !== undefined)
        .map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe"));

/**
 * The Google account that the bot joins Meet with. Meet turns away a guest whose browser a program
 * runs, so the bot gets an account of its own (decision 46). The owner signs it in by hand in an
 * ordinary Chrome window: RightThere never sees the password, and hides nothing when it joins.
 */
export class MeetAccount {
  readonly #folder: string;
  #signingIn = false;

  constructor(dataDir: string) {
    this.#folder = join(dataDir, "meet-account");
  }

  get #mark() {
    return join(this.#folder, "signed-in");
  }

  state() {
    return { signedIn: existsSync(this.#mark), signingIn: this.#signingIn };
  }

  /** Opens Chrome for the owner. What happened is looked at after they close it. */
  async signIn(): Promise<void> {
    if (this.#signingIn) return;
    const chrome = chromePaths().find(existsSync);
    if (!chrome) throw new NotStartedError("Install Google Chrome first.");
    this.#signingIn = true;
    try {
      await mkdir(this.#folder, { recursive: true });
      await rm(this.#mark, { force: true });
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
      child.once("error", () => {
        this.#signingIn = false;
      });
      child.once("exit", () => {
        void this.#check().finally(() => {
          this.#signingIn = false;
        });
      });
    } catch (error) {
      this.#signingIn = false;
      throw error;
    }
  }

  /** The sign-in no longer works. The settings then offer to sign in again. */
  async forget(): Promise<void> {
    await rm(this.#mark, { force: true });
  }

  async signOut(): Promise<void> {
    await rm(this.#folder, { recursive: true, force: true });
  }

  /** The bot's own browser, with the account it was signed in to. One at a time. */
  async open(args: string[]): Promise<BrowserContext> {
    const chromium = await browserEngine();
    return chromium.launchPersistentContext(this.#folder, {
      channel: "chrome",
      headless: false,
      locale: "en-US",
      acceptDownloads: false,
      args,
      // Playwright's stand-ins for the system's key store could not read what Chrome saved.
      ignoreDefaultArgs: ["--password-store=basic", "--use-mock-keychain"],
    });
  }

  async #check(): Promise<void> {
    let context: BrowserContext | undefined;
    try {
      context = await this.open(["--window-position=-32000,-32000"]);
      const page = await context.newPage();
      await page.goto("https://myaccount.google.com/", { timeout: CHECK_MS });
      if (new URL(page.url()).host === "myaccount.google.com") await writeFile(this.#mark, "");
    } catch {
      // Not signed in, as far as we can tell.
    } finally {
      await context?.close().catch(() => {});
    }
  }
}

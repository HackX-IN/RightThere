import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { browserEngine } from "./chrome.ts";
import type { MeetingSite } from "./meeting-link.ts";
import { NotStartedError } from "./tool-source.ts";

const CHECK_MS = 45_000;
const SETTLE_MS = 6_000;

/** Where the owner signs in, and a page that only a signed-in account is left on. */
const SITES: Record<
  MeetingSite,
  { mark: string; signIn: string; home: string; in: (url: URL) => boolean }
> = {
  meet: {
    mark: "signed-in",
    signIn: "https://accounts.google.com/ServiceLogin?continue=https://myaccount.google.com/",
    home: "https://myaccount.google.com/",
    in: (url) => url.host === "myaccount.google.com",
  },
  clickup: {
    mark: "signed-in-clickup",
    signIn: "https://app.clickup.com/login",
    home: "https://app.clickup.com/",
    in: (url) =>
      url.host === "app.clickup.com" && !/^\/(login|signup|onboarding)/.test(url.pathname),
  },
};
const ALL = Object.keys(SITES) as MeetingSite[];
/** Left where an app wanted the owner once, so that the settings can say so. */
const STUCK = "needs-owner-";
const POPUP_MS = 20_000;
const CONNECT_MS = 45_000;

const chromePaths = () =>
  process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter((root) => root !== undefined)
        .map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe"));

/**
 * The one account that every bot joins meetings with (decision 62). It is a browser profile of its
 * own. The owner signs in to Google once, by hand, in an ordinary Chrome window: RightThere never
 * sees the password. Another app is connected when a bot first needs it, by pressing that app's own
 * "Continue with Google". Nothing is hidden, and an app that refuses is left to the owner.
 */
export class BotAccount {
  readonly #folder: string;
  /** The owner has the sign-in window open, or what they did there is being looked at. */
  #signingIn = false;
  /** A bot is in a meeting with it. Chrome lets only one program at a time use a profile. */
  #inUse = false;

  constructor(dataDir: string) {
    // The folder keeps the name it had when it was for Google only, so that it stays signed in.
    this.#folder = join(dataDir, "meet-account");
  }

  #mark(site: MeetingSite) {
    return join(this.#folder, SITES[site].mark);
  }

  signedIn(site: MeetingSite): boolean {
    return existsSync(this.#mark(site));
  }

  #stuck(site: MeetingSite) {
    return join(this.#folder, STUCK + site);
  }

  /** Whether a bot may set off for a meeting there: signed in, or worth a try with Google. */
  canJoin(site: MeetingSite): boolean {
    return this.signedIn(site) || (this.signedIn("meet") && !existsSync(this.#stuck(site)));
  }

  state() {
    const google = this.#mark("meet");
    return {
      signingIn: this.#signingIn,
      /** Its address, when Google's page showed one. */
      name: existsSync(google) ? readFileSync(google, "utf8").slice(0, 200) : "",
      added: ALL.some((site) => this.signedIn(site)),
      /** Apps that did not take the account by themselves. */
      stuck: ALL.filter((site) => existsSync(this.#stuck(site))),
    };
  }

  #free(): void {
    if (this.#inUse) throw new NotStartedError("Your bot is in a meeting. Try again after it.");
  }

  /** Opens Chrome for the owner. What happened is looked at after they close it. */
  async signIn(site: MeetingSite = "meet"): Promise<void> {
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
          SITES[site].signIn,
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

  /** The sign-in of one app no longer works. The settings then offer to connect it again. */
  async forget(site: MeetingSite): Promise<void> {
    await rm(this.#mark(site), { force: true });
  }

  /** Signs the account out everywhere, by removing its browser profile. */
  async remove(): Promise<void> {
    this.#free();
    if (this.#signingIn) throw new NotStartedError("Close the sign-in window first.");
    await rm(this.#folder, { recursive: true, force: true });
  }

  /**
   * Signs in to an app with the Google account that is already here. Only a sign-in: an app that
   * wants a new account, a code or a person gets the owner.
   */
  async connect(site: MeetingSite, args: string[], signal: AbortSignal): Promise<void> {
    const context = await this.open(args);
    const abort = () => void context.close().catch(() => {});
    signal.addEventListener("abort", abort, { once: true });
    try {
      const { signIn, in: isIn } = SITES[site];
      const done = await continueWithGoogle(context, signIn, isIn, this.state().name);
      signal.throwIfAborted();
      if (!done) {
        await writeFile(this.#stuck(site), "");
        throw new NotStartedError(
          "ClickUp wants you to sign your bot in once. Open Settings, Meetings, and press Sign in.",
        );
      }
      await writeFile(this.#mark(site), "");
    } finally {
      signal.removeEventListener("abort", abort);
      await context.close().catch(() => {});
    }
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

  /** Looks at every app, because the owner may have signed in to more than one in the window. */
  async #check(): Promise<void> {
    const context = await this.open(["--window-position=-32000,-32000"]).catch(() => undefined);
    if (!context) return;
    try {
      await Promise.all(ALL.map((site) => this.#look(context, site)));
    } finally {
      await context.close().catch(() => {});
    }
  }

  async #look(context: BrowserContext, site: MeetingSite): Promise<void> {
    try {
      const page = await context.newPage();
      await page.goto(SITES[site].home, { timeout: CHECK_MS });
      // A page that sends a stranger to its sign-in does so a moment after it has loaded.
      await page.waitForTimeout(SETTLE_MS);
      if (!SITES[site].in(new URL(page.url()))) return await this.forget(site);
      await writeFile(this.#mark(site), site === "meet" ? await addressOn(page) : "");
      await rm(this.#stuck(site), { force: true });
    } catch {
      // Without an answer nothing is known, so what was known stays.
    }
  }
}

/** Presses the app's own Google button and picks the account in Google's window. */
export async function continueWithGoogle(
  context: BrowserContext,
  address: string,
  isIn: (url: URL) => boolean,
  account: string,
  patience = POPUP_MS,
): Promise<boolean> {
  const page = await context.newPage();
  const inside = () => isIn(new URL(page.url()));
  await page.goto(address, { timeout: CONNECT_MS }).catch(() => {
    // Not a refusal, so it is tried again the next time.
    throw new NotStartedError("The sign-in page of this meeting app could not be opened.");
  });
  try {
    const button = page
      .frameLocator('iframe[src^="https://accounts.google.com/gsi/button"]')
      .getByRole("button")
      .first();
    const opened = page.waitForEvent("popup", { timeout: patience });
    opened.catch(() => {});
    await button.click({ timeout: patience });
    const popup = await opened;
    // Only on Google's own pages, and only what a sign-in needs.
    const until = Date.now() + patience;
    while (!popup.isClosed() && Date.now() < until && !inside()) {
      const url = URL.parse(popup.url());
      if (url?.origin === "https://accounts.google.com") {
        const mine = popup.locator("[data-identifier]");
        const named = account
          ? mine.and(popup.locator(`[data-identifier=${JSON.stringify(account)}]`))
          : mine;
        const next = popup.getByRole("button", { name: /^(continue|confirm)$/i });
        const target = (await named.count()) > 0 ? named : next;
        await target
          .first()
          .click({ timeout: 1_000 })
          .catch(() => {});
      }
      await page.waitForTimeout(300);
    }
    await page.waitForURL((url) => isIn(url), { timeout: patience, waitUntil: "commit" });
    // Somebody who is new is let in for a moment and then sent on to sign up.
    await page.waitForTimeout(SETTLE_MS);
    return inside();
  } catch {
    return false;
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

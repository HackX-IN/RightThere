import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserContext } from "playwright-core";
import { browserEngine } from "./chrome.ts";
import type { MeetingSite } from "./meeting-link.ts";
import { NotStartedError } from "./tool-source.ts";

const CHECK_MS = 45_000;
const SETTLE_MS = 6_000;

/** Where the owner signs in, and a page that only a signed-in account is left on. */
const SITES: Record<
  MeetingSite,
  {
    mark: string;
    signIn: string;
    home: string;
    in: (url: URL) => boolean;
    /** What signing out of this site alone clears. */
    cookies: RegExp;
    origins: string[];
  }
> = {
  meet: {
    mark: "signed-in",
    signIn: "https://accounts.google.com/ServiceLogin?continue=https://myaccount.google.com/",
    home: "https://myaccount.google.com/",
    in: (url) => url.host === "myaccount.google.com",
    cookies: /(^|\.)google\.com$/,
    origins: ["https://accounts.google.com", "https://meet.google.com"],
  },
  clickup: {
    mark: "signed-in-clickup",
    signIn: "https://app.clickup.com/login",
    home: "https://app.clickup.com/",
    in: (url) => url.host === "app.clickup.com" && !url.pathname.startsWith("/login"),
    cookies: /(^|\.)clickup\.com$/,
    origins: ["https://app.clickup.com"],
  },
};

const chromePaths = () =>
  process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
        .filter((root) => root !== undefined)
        .map((root) => join(root, "Google", "Chrome", "Application", "chrome.exe"));

/** The one browser profile. Chrome lets only one program at a time use it. */
interface Profile {
  folder: string;
  /** The site the owner is signing in to right now. */
  signingIn?: MeetingSite;
  /** A bot is in a meeting with it. */
  inUse: boolean;
}

export type MeetingAccounts = Record<MeetingSite, MeetingAccount>;

export function meetingAccounts(dataDir: string): MeetingAccounts {
  // The folder keeps the name it had when it was for Google only, so that it stays signed in.
  const profile: Profile = { folder: join(dataDir, "meet-account"), inUse: false };
  return {
    meet: new MeetingAccount(profile, "meet"),
    clickup: new MeetingAccount(profile, "clickup"),
  };
}

/**
 * The bot's sign-in at one kind of meeting. Both sit in the bot's own browser profile, where each
 * site keeps its own, so ClickUp can use the same Google account or another (decisions 46 and 49).
 * The owner signs in by hand in an ordinary Chrome window: RightThere never sees the password, and
 * hides nothing when it joins.
 */
export class MeetingAccount {
  readonly #profile: Profile;
  readonly #site: MeetingSite;

  constructor(profile: Profile, site: MeetingSite) {
    this.#profile = profile;
    this.#site = site;
  }

  get #mark() {
    return join(this.#profile.folder, SITES[this.#site].mark);
  }

  state() {
    return { signedIn: existsSync(this.#mark), signingIn: this.#profile.signingIn === this.#site };
  }

  #free(): void {
    if (this.#profile.inUse) {
      throw new NotStartedError("Your bot is in a meeting. Try again after it.");
    }
    if (this.#profile.signingIn && this.#profile.signingIn !== this.#site) {
      throw new NotStartedError("Close the other sign-in window first.");
    }
  }

  /** Opens Chrome for the owner. What happened is looked at after they close it. */
  async signIn(): Promise<void> {
    this.#free();
    if (this.#profile.signingIn) return;
    const chrome = chromePaths().find(existsSync);
    if (!chrome) throw new NotStartedError("Install Google Chrome first.");
    this.#profile.signingIn = this.#site;
    const done = () => {
      delete this.#profile.signingIn;
    };
    try {
      await mkdir(this.#profile.folder, { recursive: true });
      await rm(this.#mark, { force: true });
      const child = spawn(
        chrome,
        [
          `--user-data-dir=${this.#profile.folder}`,
          "--no-first-run",
          "--no-default-browser-check",
          SITES[this.#site].signIn,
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

  /** The sign-in no longer works. The settings then offer to sign in again. */
  async forget(): Promise<void> {
    await rm(this.#mark, { force: true });
  }

  /** Signs out of this site. The last one out takes the whole profile with it. */
  async signOut(): Promise<void> {
    this.#free();
    await rm(this.#mark, { force: true });
    const { folder } = this.#profile;
    if (!Object.values(SITES).some(({ mark }) => existsSync(join(folder, mark)))) {
      await rm(folder, { recursive: true, force: true });
      return;
    }
    const { cookies, origins } = SITES[this.#site];
    await this.#inBackground(async (context) => {
      await context.clearCookies({ domain: cookies });
      const session = await context.newCDPSession(await context.newPage());
      for (const origin of origins) {
        await session.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      }
    });
  }

  /** The bot's own browser, with what it is signed in to. One meeting at a time. */
  async open(args: string[]): Promise<BrowserContext> {
    this.#profile.inUse = true;
    try {
      const context = await this.#launch(args);
      context.once("close", () => {
        this.#profile.inUse = false;
      });
      return context;
    } catch (error) {
      this.#profile.inUse = false;
      throw error;
    }
  }

  async #launch(args: string[]): Promise<BrowserContext> {
    const chromium = await browserEngine();
    return chromium.launchPersistentContext(this.#profile.folder, {
      channel: "chrome",
      headless: false,
      locale: "en-US",
      acceptDownloads: false,
      args,
      // Playwright's stand-ins for the system's key store could not read what Chrome saved.
      ignoreDefaultArgs: ["--password-store=basic", "--use-mock-keychain"],
    });
  }

  async #inBackground(work: (context: BrowserContext) => Promise<void>): Promise<void> {
    const context = await this.open(["--window-position=-32000,-32000"]);
    try {
      await work(context);
    } finally {
      await context.close().catch(() => {});
    }
  }

  async #check(): Promise<void> {
    const site = SITES[this.#site];
    await this.#inBackground(async (context) => {
      const page = await context.newPage();
      await page.goto(site.home, { timeout: CHECK_MS });
      // A page that sends a stranger to its sign-in does so a moment after it has loaded.
      await page.waitForTimeout(SETTLE_MS);
      if (site.in(new URL(page.url()))) await writeFile(this.#mark, "");
    }).catch(() => {
      // Not signed in, as far as we can tell.
    });
  }
}

import { randomBytes } from "node:crypto";
import { AsyncEntry } from "@napi-rs/keyring";
import { eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { secrets, settings } from "./schema.ts";
import { decodeKey, type Vault } from "./vault.ts";

/** What the owner has to know about the key. "asking": the system waits for their answer. */
export type LockState = "open" | "opening" | "asking" | "refused" | "missing";

/** The one entry of a name in the system's keychain. */
export interface KeyEntry {
  getPassword(): Promise<string | null | undefined>;
  setPassword(value: string): Promise<void>;
}

/** Nobody answers a question of the system in less. */
const ASKED_MS = 1_000;
const ACCOUNT = "vault.account";

/**
 * Opens the vault while the app is already in use: the system may ask the owner first, and that can
 * take as long as they like.
 *
 * macOS lets only the program that stored an entry read it without a question. After an update
 * without a certificate the app counts as another program, and "Allow" holds for one time only. So a
 * key that had to be asked for is stored once more by this very program, and read from there.
 * The first entry stays: an older version reads it, and it is the one copy that is known to work.
 */
export class VaultLock {
  #state: LockState = "opening";
  #trying: Promise<void> | undefined;
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #events: Events;
  readonly #base: string;
  readonly #entry: (account: string) => KeyEntry;
  readonly #asks: boolean;
  readonly #askedMs: number;

  constructor(
    { db, vault, events }: { db: Db; vault: Vault; events: Events },
    account: string,
    entry = (name: string): KeyEntry => new AsyncEntry("RightThere", name),
    asks = process.platform === "darwin",
    askedMs = ASKED_MS,
  ) {
    this.#db = db;
    this.#vault = vault;
    this.#events = events;
    this.#base = `vault:${account}`;
    this.#entry = entry;
    this.#asks = asks;
    this.#askedMs = askedMs;
  }

  get state(): LockState {
    return this.#state;
  }

  /** Ends when the key is there, or when it is clear that it will not come. Never fails. */
  open(): Promise<void> {
    if (this.#state === "open") return Promise.resolve();
    this.#trying ??= this.#open().finally(() => {
      this.#trying = undefined;
    });
    return this.#trying;
  }

  async #open(): Promise<void> {
    this.#become("opening");
    const late = setTimeout(() => this.#become("asking"), this.#askedMs);
    const began = Date.now();
    try {
      const own = this.#db.select().from(settings).where(eq(settings.name, ACCOUNT)).get()?.value;
      const saved =
        (own && (await this.#entry(own).getPassword())) ||
        (await this.#entry(this.#base).getPassword());
      const wasAsked = Date.now() - began >= this.#askedMs;
      if (saved) {
        this.#vault.unlock(decodeKey(saved));
        if (this.#asks && wasAsked) await this.#keep(saved).catch(() => {});
      } else if (this.#db.select().from(secrets).limit(1).get()) {
        // A new key would make the saved secrets unreadable for good.
        return this.#become("missing");
      } else {
        const key = randomBytes(32);
        await this.#entry(this.#base).setPassword(key.toString("base64"));
        this.#vault.unlock(key);
      }
      this.#become("open");
    } catch {
      this.#become("refused");
    } finally {
      clearTimeout(late);
    }
  }

  /** Used only once it can be read back. */
  async #keep(saved: string): Promise<void> {
    const name = `${this.#base}#${randomBytes(6).toString("hex")}`;
    const entry = this.#entry(name);
    await entry.setPassword(saved);
    if ((await entry.getPassword()) !== saved) return;
    this.#db
      .insert(settings)
      .values({ name: ACCOUNT, value: name })
      .onConflictDoUpdate({ target: settings.name, set: { value: name } })
      .run();
  }

  #become(state: LockState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#events.changed();
  }
}

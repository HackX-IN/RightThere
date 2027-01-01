import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Entry } from "@napi-rs/keyring";
import { eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { secrets } from "./schema.ts";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** Encrypts with AES-256-GCM. `context` must match when opening, so records cannot be swapped. */
export function seal(key: Buffer, context: string, plain: Buffer): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function open(key: Buffer, context: string, sealed: Buffer): Buffer {
  const nonce = sealed.subarray(0, NONCE_BYTES);
  const tag = sealed.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES })
    .setAAD(Buffer.from(context))
    .setAuthTag(tag);
  return Buffer.concat([
    decipher.update(sealed.subarray(NONCE_BYTES + TAG_BYTES)),
    decipher.final(),
  ]);
}

/** The system has not handed out the key yet, or will not. Written for the owner. */
export class VaultLockedError extends Error {
  constructor() {
    super("Your saved keys are still locked. Answer the question of your computer first.");
  }
}

/** Holds the owner's secrets. Only server code can read a value; the API shows names. */
export class Vault {
  readonly #db: Db;
  #key: Buffer | undefined;

  /** Without a key it is locked: names can be read, values cannot. */
  constructor(db: Db, key?: Buffer) {
    this.#db = db;
    if (key) this.unlock(key);
  }

  unlock(key: Buffer): void {
    if (key.length !== KEY_BYTES) throw new Error("The vault key must be 32 bytes.");
    this.#key = key;
  }

  #open(): Buffer {
    if (!this.#key) throw new VaultLockedError();
    return this.#key;
  }

  set(name: string, value: string): void {
    const row = this.#db
      .select({ id: secrets.id })
      .from(secrets)
      .where(eq(secrets.name, name))
      .get();
    const id = row?.id ?? crypto.randomUUID();
    const sealed = seal(this.#open(), id, Buffer.from(value));
    this.#db
      .insert(secrets)
      .values({ id, name, sealed })
      .onConflictDoUpdate({ target: secrets.id, set: { sealed, updatedAt: Date.now() } })
      .run();
  }

  get(name: string): string | undefined {
    const row = this.#db.select().from(secrets).where(eq(secrets.name, name)).get();
    return row && open(this.#open(), row.id, row.sealed).toString();
  }

  delete(name: string): void {
    this.#db.delete(secrets).where(eq(secrets.name, name)).run();
  }

  names(): string[] {
    return this.#db
      .select({ name: secrets.name })
      .from(secrets)
      .orderBy(secrets.name)
      .all()
      .map((row) => row.name);
  }
}

/** Reads the master key from a mounted file (Docker) or from the system keychain. */
export function loadVaultKey(db: Db, options: { keyFile?: string | undefined; account: string }) {
  if (options.keyFile) return decodeKey(readFileSync(options.keyFile, "utf8"));

  const entry = new Entry("RightThere", `vault:${options.account}`);
  const saved = entry.getPassword();
  if (saved) return decodeKey(saved);
  // A new key would make the saved secrets unreadable for good, so stop and let the owner decide.
  if (db.select().from(secrets).limit(1).get()) {
    throw new Error("The vault key is missing from the system keychain.");
  }
  const key = randomBytes(KEY_BYTES);
  entry.setPassword(key.toString("base64"));
  return key;
}

export function decodeKey(text: string): Buffer {
  const key = Buffer.from(text.trim(), "base64");
  if (key.length !== KEY_BYTES) throw new Error("The vault key is not 32 bytes of base64.");
  return key;
}

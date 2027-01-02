import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db.ts";
import { Events } from "../src/events.ts";
import { Vault, VaultLockedError } from "../src/vault.ts";
import { type KeyEntry, VaultLock } from "../src/vault-lock.ts";

const BASE = "vault:/home";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A keychain in which reading an entry takes as long as the owner needs to answer. */
function world(saved: Record<string, string> = {}, askMs = 0) {
  const db = openDatabase(":memory:");
  const keychain = new Map(Object.entries(saved));
  const own = new Set<string>();
  const reads: string[] = [];
  const answer = { yes: true };
  const entry = (name: string): KeyEntry => ({
    getPassword: async () => {
      reads.push(name);
      if (!own.has(name) && keychain.has(name)) {
        await wait(askMs);
        if (!answer.yes) throw new Error("denied");
      }
      return keychain.get(name) ?? null;
    },
    setPassword: async (value) => {
      keychain.set(name, value);
      own.add(name);
    },
  });
  const start = (asks = true) => {
    const vault = new Vault(db);
    return {
      vault,
      lock: new VaultLock({ db, vault, events: new Events() }, "/home", entry, asks, 30),
    };
  };
  return { db, keychain, reads, answer, start };
}
const someKey = () => randomBytes(32).toString("base64");

describe("opening the vault while the app is in use", () => {
  it("makes a key for a new owner without a question", async () => {
    const { start, keychain } = world();
    const { vault, lock } = start();
    await lock.open();
    expect(lock.state).toBe("open");
    vault.set("a", "secret");
    expect(vault.get("a")).toBe("secret");
    expect([...keychain.keys()]).toEqual([BASE]);
  });

  it("reads and writes nothing until the owner has answered, and says that it waits", async () => {
    const { start } = world({ [BASE]: someKey() }, 80);
    const { vault, lock } = start();
    const opened = lock.open();
    expect(() => vault.set("a", "secret")).toThrow(VaultLockedError);
    expect(vault.names()).toEqual([]);
    await wait(50);
    expect(lock.state).toBe("asking");
    await opened;
    expect(lock.state).toBe("open");
    vault.set("a", "secret");
  });

  it("is asked once only: the next start reads the copy that the app stored itself", async () => {
    const key = someKey();
    const { start, keychain, reads } = world({ [BASE]: key }, 60);
    const first = start();
    await first.lock.open();
    first.vault.set("a", "secret");
    expect(keychain.size).toBe(2);
    expect(keychain.get(BASE)).toBe(key);
    reads.length = 0;
    const next = start();
    await next.lock.open();
    expect(reads).not.toContain(BASE);
    expect(next.vault.get("a")).toBe("secret");
    expect(keychain.size).toBe(2);
  });

  it("falls back to the first entry when its copy is gone, and keeps no copy elsewhere", async () => {
    const { start, keychain } = world({ [BASE]: someKey() }, 60);
    await start().lock.open();
    for (const name of keychain.keys()) if (name !== BASE) keychain.delete(name);
    const again = start();
    await again.lock.open();
    expect(again.lock.state).toBe("open");

    const windows = world({ [BASE]: someKey() }, 60);
    await windows.start(false).lock.open();
    expect(windows.keychain.size).toBe(1);
  });

  it("stays locked after a no, and opens when the owner changes their mind", async () => {
    const { start, answer } = world({ [BASE]: someKey() });
    answer.yes = false;
    const { vault, lock } = start();
    await lock.open();
    expect(lock.state).toBe("refused");
    expect(() => vault.set("a", "b")).toThrow(VaultLockedError);
    answer.yes = true;
    await lock.open();
    expect(lock.state).toBe("open");
  });

  it("never makes a new key while there are secrets that need the old one", async () => {
    const { db, start, keychain } = world();
    new Vault(db, randomBytes(32)).set("a", "secret");
    const { lock } = start();
    await lock.open();
    expect(lock.state).toBe("missing");
    expect(keychain.size).toBe(0);
  });
});

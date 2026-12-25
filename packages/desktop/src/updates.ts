import { readFile, rename, writeFile } from "node:fs/promises";
import { z } from "zod";

/** The one place that says where releases are published. */
export const REPOSITORY = "HackX-IN/RightThere";

const LATEST = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
const EVERY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 512 * 1024;
const TAG = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

const release = z.object({ tag_name: z.string().regex(TAG) });
const stored = z.object({ checkedAt: z.number(), tag: z.string().regex(TAG).nullable() });
type Stored = z.infer<typeof stored>;

/** Whether the release tag names a later version than the one that runs. */
export function isNewer(tag: string, running: string): boolean {
  const theirs = TAG.exec(tag);
  const ours = TAG.exec(running);
  if (!theirs || !ours) return false;
  for (let part = 1; part <= 3; part++) {
    const difference = Number(theirs[part]) - Number(ours[part]);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/**
 * Asks GitHub at most once a day whether there is a newer release. It only reads a version
 * number: nothing is downloaded or run, because the installer is unsigned.
 */
export class Updates {
  readonly #file: string;
  readonly #version: string;
  readonly #enabled: () => boolean;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  #tag: string | null = null;
  #running: Promise<string | null> | undefined;

  constructor(options: {
    file: string;
    version: string;
    enabled: () => boolean;
    fetch?: typeof fetch;
    now?: () => number;
  }) {
    this.#file = options.file;
    this.#version = options.version;
    this.#enabled = options.enabled;
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? Date.now;
  }

  /** The newer version's tag, or null. Never throws: a failed check is not the owner's problem. */
  async check(): Promise<string | null> {
    if (!this.#enabled()) return null;
    this.#running ??= this.#check().finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  /** The release page of the newer version. Built here, never taken from the answer. */
  page(): string | null {
    if (!this.#enabled() || !this.#tag || !isNewer(this.#tag, this.#version)) return null;
    return `https://github.com/${REPOSITORY}/releases/tag/${this.#tag}`;
  }

  async #check(): Promise<string | null> {
    const last = await this.#read();
    const age = this.#now() - (last?.checkedAt ?? 0);
    let tag = last?.tag ?? null;
    // A time in the future means the clock was changed, so it does not count.
    if (!last || age >= EVERY_MS || age < 0) {
      // A failed try counts too, so that it is not repeated all day.
      const checkedAt = this.#now();
      await this.#write({ checkedAt, tag });
      tag = (await this.#ask()) ?? tag;
      await this.#write({ checkedAt, tag });
    }
    this.#tag = tag;
    return tag && isNewer(tag, this.#version) ? tag : null;
  }

  async #ask(): Promise<string | null> {
    try {
      const answer = await this.#fetch(LATEST, {
        // GitHub wants a User-Agent. This one says nothing about the computer or the owner.
        headers: { accept: "application/vnd.github+json", "user-agent": "RightThere" },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // 404 while there is no release, or while the repository is private.
      if (!answer.ok || !answer.body) {
        await answer.body?.cancel();
        return null;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      // Leaving the loop early also cancels the download.
      for await (const chunk of answer.body) {
        size += chunk.byteLength;
        if (size > MAX_BYTES) return null;
        chunks.push(chunk);
      }
      return release.parse(JSON.parse(Buffer.concat(chunks).toString("utf8"))).tag_name;
    } catch {
      return null;
    }
  }

  async #read(): Promise<Stored | null> {
    try {
      return stored.parse(JSON.parse(await readFile(this.#file, "utf8")));
    } catch {
      return null;
    }
  }

  async #write(next: Stored): Promise<void> {
    try {
      await writeFile(`${this.#file}.new`, JSON.stringify(next));
      await rename(`${this.#file}.new`, this.#file);
    } catch {
      // Then it asks again the next time.
    }
  }
}

import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const DOWNLOAD_MS = 60 * 60_000;

/** A file of a model. Its address and checksum are fixed, so nobody can swap it later. */
export interface ModelFile {
  name: string;
  size: number;
  sha256: string;
  url: string;
}

/** A file of the wrong size was cut short, so it counts as missing and is fetched again. */
const isWhole = (path: string, size: number) =>
  statSync(path, { throwIfNoEntry: false })?.size === size;

/** The files of one model in one folder, which the owner downloads once. */
export class ModelFiles {
  readonly dir: string;
  readonly #files: readonly ModelFile[];
  readonly #total: number;
  readonly #changed: () => void;
  #download: AbortController | undefined;
  #done = 0;
  #problem = "";

  constructor(dir: string, files: readonly ModelFile[], changed: () => void) {
    this.dir = dir;
    this.#files = files;
    this.#total = files.reduce((sum, { size }) => sum + size, 0);
    this.#changed = changed;
  }

  ready(): boolean {
    return this.#files.every(({ name, size }) => isWhole(join(this.dir, name), size));
  }

  state() {
    return {
      ready: this.ready(),
      loading: Boolean(this.#download),
      done: this.#done,
      total: this.#total,
      problem: this.#problem,
    };
  }

  /** What went wrong while using the files, for the owner to see. */
  report(problem: string): void {
    if (this.#problem === problem) return;
    this.#problem = problem;
    this.#changed();
  }

  /** Fetches the files. Only the owner starts this. */
  async download(): Promise<void> {
    if (this.#download || this.ready()) return;
    const stop = new AbortController();
    this.#download = stop;
    this.#problem = "";
    this.#done = 0;
    this.#changed();
    try {
      await mkdir(this.dir, { recursive: true });
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(DOWNLOAD_MS)]);
      for (const file of this.#files) await this.#fetch(file, signal);
    } catch {
      this.#problem = stop.signal.aborted ? "" : "The download did not finish. Try again.";
    } finally {
      this.#download = undefined;
      this.#changed();
    }
  }

  stopDownload(): void {
    this.#download?.abort();
  }

  async #fetch({ name, size, sha256, url }: ModelFile, signal: AbortSignal) {
    const target = join(this.dir, name);
    if (isWhole(target, size)) {
      this.#done += size;
      return;
    }
    const partial = `${target}.part`;
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const hash = createHash("sha256");
    const output = await open(partial, "w");
    let written = 0;
    let shown = Date.now();
    try {
      for await (const chunk of response.body) {
        written += chunk.length;
        if (written > size) throw new Error("The file is too long.");
        hash.update(chunk);
        await output.write(chunk);
        this.#done += chunk.length;
        if (Date.now() - shown > 700) {
          shown = Date.now();
          this.#changed();
        }
      }
      // Without this, a power cut after the rename can leave a file with holes in it.
      await output.sync();
    } finally {
      await output.close();
    }
    if (hash.digest("hex") !== sha256) {
      await rm(partial, { force: true });
      throw new Error("The file is not the expected one.");
    }
    await rename(partial, target);
  }
}

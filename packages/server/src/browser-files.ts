import { readdirSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { BlockedAddressError, guardedFetch } from "./guarded-fetch.ts";
import { NotStartedError } from "./tool-source.ts";

/** For one download, and for a PDF that is read. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** For everything that one bot has saved. */
export const MAX_FOLDER_BYTES = 200 * 1024 * 1024;
const MAX_FILES = 100;
const MAX_PDF_PAGES = 500;

export type FileFetch = (address: string, init: RequestInit) => Promise<Response>;

export const fileFetch: FileFetch = guardedFetch({
  maxBytes: MAX_FILE_BYTES,
  timeoutMs: 60_000,
});

export interface Fetched {
  bytes: Uint8Array;
  type: string;
  disposition: string;
}

/** Gets a file with the guarded rules, never through the page. */
export async function fetchFile(
  get: FileFetch,
  address: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<Fetched> {
  try {
    const answer = await get(address, {
      headers,
      ...(signal ? { signal } : {}),
    });
    if (!answer.ok) {
      await answer.body?.cancel();
      throw new NotStartedError(`The site refused to send this file (${answer.status}).`);
    }
    return {
      bytes: new Uint8Array(await answer.arrayBuffer()),
      type: (answer.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "",
      disposition: answer.headers.get("content-disposition") ?? "",
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof NotStartedError) throw error;
    if (error instanceof BlockedAddressError) throw new NotStartedError(error.message);
    const large = error instanceof Error && /too large/.test(error.message);
    throw new NotStartedError(
      large ? "This file is larger than 25 MB." : "The file could not be fetched.",
    );
  }
}

export const isPdf = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-");

/** A PDF from a stranger can keep its reader busy for ever, so it is read beside the app. */
const PDF_MS = 30_000;
const PDF_MEMORY_MB = 512;

/** The words of a PDF, page by page, up to `maxChars`. */
export function pdfText(
  bytes: Uint8Array,
  maxChars: number,
  signal?: AbortSignal,
): Promise<string> {
  const refused = "This PDF cannot be read. It may be damaged, too complex or need a password.";
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      join(import.meta.dirname, `pdf-worker${extname(import.meta.filename)}`),
      {
        workerData: { bytes, maxChars, maxPages: MAX_PDF_PAGES },
        resourceLimits: { maxOldGenerationSizeMb: PDF_MEMORY_MB },
      },
    );
    const late = AbortSignal.any([AbortSignal.timeout(PDF_MS), ...(signal ? [signal] : [])]);
    const stop = () =>
      end(() => reject(signal?.aborted ? signal.reason : new NotStartedError(refused)));
    const end = (settle: () => void) => {
      late.removeEventListener("abort", stop);
      void worker.terminate();
      settle();
    };
    late.addEventListener("abort", stop, { once: true });
    worker.once("message", (text: unknown) =>
      end(() => (typeof text === "string" ? resolve(text) : reject(new NotStartedError(refused)))),
    );
    worker.once("error", () => end(() => reject(new NotStartedError(refused))));
    worker.once("exit", () => end(() => reject(new NotStartedError(refused))));
  });
}

/** The names of the saved files. Folders and links are not files of ours. */
export function savedFiles(folder: string): string[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** A name from a site, made into one that is only a name, on Windows and macOS. */
export function fileName(address: string, disposition: string): string {
  const given =
    /filename\*\s*=\s*(?:utf-8'')?([^;]+)/i.exec(disposition)?.[1] ??
    /filename\s*=\s*("[^"]*"|[^;]+)/i.exec(disposition)?.[1] ??
    URL.parse(address)?.pathname.split("/").at(-1) ??
    "";
  let name = given.replace(/^\s*"|"\s*$/g, "");
  try {
    name = decodeURIComponent(name);
  } catch {
    // A lone percent sign stays as it is.
  }
  name = (name.split(/[/\\]/).at(-1) ?? "")
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, "")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = `file-${name}`;
  const extension = extname(name).slice(0, 12);
  const stem = name.slice(0, name.length - extname(name).length).slice(0, 80);
  return `${stem || "download"}${extension}`;
}

/** Writes a new file and never over another one. Returns the name that it got. */
export async function saveFile(folder: string, wanted: string, bytes: Uint8Array): Promise<string> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const names = savedFiles(folder);
  const used = names.reduce((sum, name) => sum + statSync(join(folder, name)).size, 0);
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new NotStartedError("This file is larger than 25 MB.");
  }
  if (names.length >= MAX_FILES || used + bytes.byteLength > MAX_FOLDER_BYTES) {
    throw new NotStartedError(
      "Your download folder is full. Ask the owner what to do: it is emptied when this bot is deleted.",
    );
  }
  const extension = extname(wanted);
  const stem = wanted.slice(0, wanted.length - extension.length);
  for (let number = 1; ; number++) {
    const name = number === 1 ? wanted : `${stem} (${number})${extension}`;
    try {
      await writeFile(join(folder, name), bytes, { flag: "wx", mode: 0o600 });
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || number > MAX_FILES) throw error;
    }
  }
}

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserTools } from "../src/browser.ts";
import { type FileFetch, fileFetch, fileName, saveFile } from "../src/browser-files.ts";
import { NotStartedError } from "../src/tool-source.ts";

/** What the stand-in browser shows and was asked to do. */
const world = vi.hoisted(() => ({
  url: "about:blank",
  launches: 0,
  closed: 0,
  uploaded: [] as string[],
  added: [] as unknown[],
  link: { text: "Invoice", href: "https://example.com/invoice.pdf" },
  fileField: true,
}));

vi.mock("../src/chrome.ts", async (original) => ({
  ...(await original<typeof import("../src/chrome.ts")>()),
  withInstalledBrowser: async () => {
    world.launches++;
    world.url = "about:blank";
    const locator = {
      count: async () => 1,
      // Each function that runs in the page is answered by its name.
      evaluate: async (run: { name: string; toString(): string }) => {
        if (run.name === "namesOf") return [world.link.text];
        if (run.name === "isFileField") return world.fileField;
        return world.link.href;
      },
      setInputFiles: async (path: string) => void world.uploaded.push(path),
    };
    const context = {
      pages: () => [page],
      on: () => {},
      once: () => {},
      cookies: async () => [{ name: "session", value: "s1", expires: -1 }],
      addCookies: async (cookies: unknown[]) => void world.added.push(...cookies),
      close: async () => void world.closed++,
    };
    const page = {
      on: () => {},
      once: () => {},
      isClosed: () => false,
      context: () => context,
      url: () => world.url,
      title: async () => "Title",
      goto: async (address: string) => {
        if (address.endsWith(".pdf") || address.endsWith(".zip")) {
          throw new Error("page.goto: Download is starting");
        }
        world.url = address;
        return { headers: () => ({ "content-type": "text/html" }) };
      },
      goBack: async () => {
        world.url = "https://example.com/before";
      },
      waitForLoadState: async () => {},
      waitForURL: async () => {},
      waitForTimeout: async () => {},
      evaluate: async (run: () => unknown) =>
        String(run).includes("userAgent") ? "Agent" : "text/html",
      ariaSnapshot: async () => '- link "Invoice" [ref=e1]',
      locator: () => locator,
    };
    return context;
  },
}));

/** A PDF of one page with these words. */
function pdf(words: string): Uint8Array {
  const stream = `BT /F1 24 Tf 72 700 Td (${words}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let text = "%PDF-1.4\n";
  const at = objects.map((object, index) => {
    const offset = text.length;
    text += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const table = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of at) text += `${String(offset).padStart(10, "0")} 00000 n \n`;
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  return Buffer.from(text, "latin1");
}

const get = vi.fn<FileFetch>(async (address) =>
  address.endsWith(".zip")
    ? new Response("zip", { headers: { "content-type": "application/zip" } })
    : new Response(pdf("Total due 42") as BodyInit, {
        headers: { "content-type": "application/pdf" },
      }),
);

let dir: string;
let tools: BrowserTools;
beforeEach(() => {
  Object.assign(world, {
    launches: 0,
    closed: 0,
    uploaded: [],
    added: [],
    fileField: true,
  });
  get.mockClear();
  dir = mkdtempSync(join(tmpdir(), "rightthere-files-"));
  tools = new BrowserTools(dir, undefined, get);
});
afterEach(async () => {
  vi.useRealTimers();
  await tools.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (tool: string, input: Record<string, unknown>) =>
  tools.call(tool, input, undefined, "bot").then(({ text }) => text);
const folder = () => join(dir, "bot", "RightThere downloads");
const here = "https://example.com/bills";

it("returns the words of a PDF, and reads it again until the bot leaves", async () => {
  await call("open", { address: here });
  const text = await call("open", {
    address: "https://example.com/invoice.pdf",
  });
  expect(text).toContain("Address: https://example.com/invoice.pdf");
  expect(text).toContain("Total due 42");
  expect(get.mock.calls[0]?.[1].headers).toEqual({
    cookie: "session=s1",
    "user-agent": "Agent",
  });
  expect(await call("read", {})).toContain("Total due 42");
  // The tab never moved, so going back must not leave the page under the file.
  expect(await call("back", {})).toContain(`Address: ${here}`);
});

it("follows a link to a PDF", async () => {
  await call("open", { address: here });
  expect(await call("follow", { ref: "e1" })).toContain("Total due 42");
});

it("saves only what the link says, never over another file, and uploads only by name", async () => {
  await call("open", { address: here });
  const wrong = call("download", { page: here, ref: "e1", text: "Other" });
  await expect(wrong).rejects.toThrow('says "Invoice"');
  const input = { page: here, ref: "e1", text: "Invoice" };
  expect(await call("download", input)).toContain('"invoice.pdf"');
  expect(await call("download", input)).toContain('"invoice (2).pdf"');
  expect(readFileSync(join(folder(), "invoice.pdf"), "latin1")).toContain("%PDF");

  const upload = {
    page: here,
    ref: "e2",
    field: "Invoice",
    file: "invoice.pdf",
  };
  expect(tools.refusal("upload", upload, "bot")).toBeUndefined();
  await call("upload", upload);
  expect(world.uploaded).toEqual([join(folder(), "invoice.pdf")]);

  writeFileSync(join(dir, "secret"), "key");
  for (const file of ["../../secret", join(dir, "secret"), "nothing.pdf"]) {
    expect(tools.refusal("upload", { ...upload, file }, "bot")).toContain("no such file");
    await expect(call("upload", { ...upload, file })).rejects.toBeInstanceOf(NotStartedError);
  }
  world.fileField = false;
  await expect(call("upload", upload)).rejects.toThrow("not a file field");
  expect(world.uploaded).toHaveLength(1);
});

it("saves a file that the bot opened itself", async () => {
  await call("open", { address: here });
  const address = "https://example.com/data.zip";
  expect(await call("open", { address })).toContain("not a page");
  expect(await call("download", { page: address })).toContain('"data.zip"');
});

it("saves no web page as a file, and no more than the folder holds", async () => {
  await call("open", { address: here });
  get.mockResolvedValueOnce(
    new Response("<p>Sign in</p>", {
      headers: { "content-type": "text/html" },
    }),
  );
  await expect(call("download", { page: here })).rejects.toThrow("page, not a file");
  await expect(saveFile(folder(), "big", new Uint8Array(26 * 1024 * 1024))).rejects.toThrow(
    "25 MB",
  );
  mkdirSync(folder(), { recursive: true });
  for (let n = 0; n < 100; n++) writeFileSync(join(folder(), `f${n}`), "x");
  await expect(saveFile(folder(), "one-more", new Uint8Array(1))).rejects.toThrow("full");
  expect(existsSync(join(folder(), "one-more"))).toBe(false);
});

it("refuses files from this computer", async () => {
  await expect(fileFetch("http://127.0.0.1:9/file", {})).rejects.toThrow("public internet");
});

it("makes a plain file name from what a site says", () => {
  expect(fileName("https://x.test/a/b.pdf?x=1", "")).toBe("b.pdf");
  expect(fileName("https://x.test/", 'attachment; filename="..\\..\\evil.exe"')).toBe("evil.exe");
  expect(fileName("https://x.test/%2E%2E%2Fup", "")).toBe("up");
  expect(fileName("https://x.test/", "attachment; filename*=UTF-8''na%C3%AFve.txt")).toBe(
    "naïve.txt",
  );
  expect(fileName("https://x.test/CON.txt", "")).toBe("file-CON.txt");
  expect(fileName("https://x.test/", "")).toBe("download");
});

it("closes an idle browser and brings back its page and sign-ins", async () => {
  vi.useFakeTimers();
  await call("open", { address: here });
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(world.closed).toBe(1);
  expect(await call("read", {})).toContain(`Address: ${here}`);
  expect(world.launches).toBe(2);
  expect(world.added).toHaveLength(1);
});

it("stays open while watched, and longer while the owner is asked", async () => {
  vi.useFakeTimers();
  await call("open", { address: here });
  const unwatch = tools.watch("bot");
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(world.closed).toBe(0);
  unwatch();
  tools.refusal("click", {}, "bot");
  await vi.advanceTimersByTimeAsync(20 * 60_000);
  expect(world.closed).toBe(0);
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(world.closed).toBe(1);
});

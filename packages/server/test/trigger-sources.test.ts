import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { APP_LOOKS, composioActions } from "../src/app-catalog.ts";
import {
  lookAtPage,
  lookInFolder,
  lookInput,
  readFeed,
  readLook,
  watchable,
} from "../src/trigger-sources.ts";
import { start } from "./helpers.ts";

const NOW = Date.parse("2026-12-28T09:00:00Z");
const answer = (data: unknown) =>
  JSON.stringify({ data: { results: [{ response: { successful: true, data } }] } });
const never = new AbortController().signal;

const made: string[] = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "rt-watch-"));
  made.push(path);
  return path;
};
/** Writes a file that has been there for a minute. */
const put = (dir: string, name: string, text = "words", age = 60_000) => {
  writeFileSync(join(dir, name), text);
  const at = new Date(Date.now() - age);
  utimesSync(join(dir, name), at, at);
};
afterEach(() => {
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe("what an app is asked and what its answer holds", () => {
  it("only ever asks an app to read", () => {
    for (const slug of Object.values(APP_LOOKS)) {
      const input = { tools: [{ tool_slug: slug, arguments: {} }] };
      expect(composioActions("COMPOSIO_MULTI_EXECUTE_TOOL", input)?.[0]?.reads).toBe(true);
    }
  });

  it("tells about a calendar event that starts soon, not one that began, is far or lasts a day", () => {
    const event = (id: string, minutes: number) => ({
      id,
      summary: id,
      start: { dateTime: new Date(NOW + minutes * 60_000).toISOString() },
      attendees: [{ email: "ana@example.com" }],
    });
    const items = [
      event("soon", 8),
      event("began", -5),
      event("far", 50),
      { id: "day", start: { date: "2026-12-28" } },
      { ...event("off", 5), status: "cancelled" },
    ];
    const found = readLook("calendar", answer({ items }), "10", NOW);
    expect(found.map(({ shown }) => shown.title)).toEqual(["soon"]);
    expect(found[0]?.shown.people).toBe("ana@example.com");
    expect(lookInput("calendar", "10", NOW)).toMatchObject({
      timeMin: "2026-12-28T09:00:00.000Z",
      timeMax: "2026-12-28T09:10:00.000Z",
    });
  });

  it("reads Slack messages and leaves out old ones", () => {
    const message = (ago: number, text: string) => ({
      ts: `${(NOW - ago) / 1000}.000100`.replace(/(\.\d+)\.\d+$/, "$1"),
      text,
      username: "ana",
      channel: { id: "C1", name: "sales" },
    });
    const matches = [message(60_001, "New order"), message(5 * 86_400_001, "Last week")];
    const found = readLook("slack", answer({ messages: { matches } }), "order", NOW);
    expect(found.map(({ shown }) => [shown.channel, shown.text])).toEqual([["sales", "New order"]]);
  });

  it("reads GitHub issues and pull requests, not the people and labels in them", () => {
    const items = [
      {
        html_url: "https://github.com/a/b/pull/7",
        title: "Fix it",
        user: { login: "ana", html_url: "https://github.com/ana" },
        labels: [{ name: "bug", url: "https://api.github.com/x" }],
      },
    ];
    const found = readLook("github", answer({ items }));
    expect(found).toHaveLength(1);
    expect(found[0]?.shown).toMatchObject({ from: "ana", kind: "pull request" });
    expect(lookInput("github", "repo:a/b", NOW).q).toBe("repo:a/b created:>=2026-12-26");
  });

  it("passes on why an app refused", () => {
    const refused = JSON.stringify({ data: { successful: false, error: "Not connected" } });
    expect(() => readLook("slack", refused)).toThrow("Not connected");
    expect(() => readLook("github", "no")).toThrow("GitHub gave an answer");
  });
});

describe("a page", () => {
  it("reads the entries of RSS and Atom", () => {
    const rss = `<?xml version="1.0"?><rss><channel><title>Blog</title>
      <item><title><![CDATA[One & two]]></title><link>https://a.example/1</link><guid>g1</guid>
      <description>&lt;p&gt;Hello&lt;/p&gt;</description></item></channel></rss>`;
    expect(readFeed(rss)).toEqual([
      { id: "g1", shown: { title: "One & two", link: "https://a.example/1", about: "Hello" } },
    ]);
    const atom = `<feed xmlns="x"><entry><id>e1</id><title>New</title><link rel="alternate" href="https://a.example/2"/></entry></feed>`;
    expect(readFeed(atom)?.[0]).toMatchObject({ id: "e1", shown: { link: "https://a.example/2" } });
    expect(readFeed("<html><p>rss</p></html>")).toBeUndefined();
  });

  it("is other only when its words are, not its scripts", async () => {
    const page = (words: string, script: string) => async () =>
      new Response(`<html><script>${script}</script><p>${words}</p></html>`, {
        headers: { "content-type": "text/html" },
      });
    const look = (words: string, script: string) =>
      lookAtPage("https://a.example/", never, page(words, script));
    const [first] = await look("Price 10", "a=1");
    expect((await look("Price 10", "a=2"))[0]?.id).toBe(first?.id);
    const [other] = await look("Price 12", "a=2");
    expect(other?.id).not.toBe(first?.id);
    expect(other?.shown.text).toBe("Price 12");
  });

  it("refuses this computer and the owner's network, a file, and an error page", async () => {
    for (const address of [
      "http://127.0.0.1:1/",
      "http://192.168.1.1/",
      "http://169.254.169.254/",
    ]) {
      await expect(lookAtPage(address, never)).rejects.toThrow("not on the public internet");
    }
    const file = async () => new Response("x", { headers: { "content-type": "application/zip" } });
    await expect(lookAtPage("https://a.example/", never, file)).rejects.toThrow("is a file");
    const gone = async () => new Response("", { status: 404 });
    await expect(lookAtPage("https://a.example/", never, gone)).rejects.toThrow("404");
  });

  it("reads a page made to be slow to read quickly", async () => {
    const nasty = `${"<item ".repeat(150_000)}${"<".repeat(200_000)}<script`;
    const begun = performance.now();
    readFeed(`<rss>${nasty}`);
    await lookAtPage("https://a.example/", never, async () => new Response(`a${nasty}`));
    expect(performance.now() - begun).toBeLessThan(3_000);
  });
});

describe("a folder", () => {
  it("lists settled files only", async () => {
    const dir = folder();
    put(dir, "invoice.txt");
    put(dir, "half.pdf.crdownload");
    put(dir, ".env");
    put(dir, "~$open.docx");
    put(dir, "just-now.txt", "x", 0);
    mkdirSync(join(dir, "inside"));
    expect((await lookInFolder(dir)).map(({ shown }) => shown.file)).toEqual(["invoice.txt"]);
  });

  it("may not be RightThere's own, a file, or half a path", async () => {
    const data = folder();
    mkdirSync(join(data, "deep"));
    await expect(watchable(join(data, "deep"), data)).rejects.toThrow("its own data");
    const link = join(folder(), "link");
    symlinkSync(join(data, "deep"), link, "junction");
    await expect(watchable(link, data)).rejects.toThrow("its own data");
    put(data, "a.txt");
    await expect(watchable(join(data, "a.txt"), folder())).rejects.toThrow("no folder");
    await expect(watchable("Downloads", data)).rejects.toThrow("whole path");
  });
});

describe("triggers that look on their own", () => {
  const seen = async function* () {
    yield "Seen.";
  };

  it("starts for a new file, with its words, and not for what was there", async () => {
    const world = start(seen);
    const botId = await world.addBot("Mira");
    const dir = folder();
    put(dir, "old.txt", "old words");
    const { id } = await world.api.triggers.add({
      ...{ kind: "folder", title: "Bills", task: "File it.", botId, query: dir },
    });
    const kept = async () => (await world.api.triggers.list())[0];
    await world.triggers.check();
    await expect
      .poll(() => world.triggers.check().then(() => world.api.triggers.runs({ id })))
      .toEqual([]);
    put(dir, "new.txt", "Invoice 7 over 40 euros");
    await expect
      .poll(async () => {
        await world.triggers.check();
        return (await world.api.triggers.runs({ id })).length;
      })
      .toBe(1);
    const [run] = await world.api.triggers.runs({ id });
    const [asked] = await world.settled(run?.threadId ?? "");
    expect(asked?.event).toContain("Invoice 7 over 40 euros");
    expect(asked?.event).not.toContain("old words");
    await world.triggers.check();
    expect(await world.api.triggers.runs({ id })).toHaveLength(1);
    expect(await kept()).toMatchObject({ problem: null });
  });

  it("starts when a page changes, and says why when it cannot be opened", async () => {
    const page = { words: "Sold out", status: 200, asked: 0 };
    const world = start(seen, undefined, undefined, undefined, undefined, undefined, {
      fetch: async () => {
        page.asked++;
        return new Response(`<p>${page.words}</p>`, { status: page.status });
      },
    });
    const botId = await world.addBot("Mira");
    const fields = { kind: "page" as const, title: "Shop", task: "Tell me.", botId };
    const query = "https://shop.example/bike";
    const { id } = await world.api.triggers.add({ ...fields, query });
    await expect.poll(() => page.asked).toBe(1);
    page.words = "In stock";
    await world.triggers.check();
    // Somebody else's site is not asked again so soon.
    expect(page.asked).toBe(1);
    // Saving it with other words looks at once, and what it knows stays.
    await world.api.triggers.update({ id, ...fields, task: "Tell me now.", query });
    await expect.poll(async () => (await world.api.triggers.runs({ id })).length).toBe(1);
    page.status = 500;
    await world.api.triggers.update({ id, ...fields, query });
    await expect
      .poll(async () => (await world.api.triggers.list())[0]?.problem)
      .toBe("The page answered with 500.");
  });

  it("can be tried with the newest thing there is, without waiting for a new one", async () => {
    const world = start(seen);
    const botId = await world.addBot("Mira");
    const dir = folder();
    const fields = { kind: "folder" as const, title: "Bills", task: "File it.", botId, query: dir };
    const { id } = await world.api.triggers.add(fields);
    await expect(world.api.triggers.tryOut({ id })).rejects.toThrow("nothing to try it with");
    put(dir, "a-new.txt", "newest words", 30_000);
    put(dir, "z-old.txt", "older words", 90_000);
    await world.api.triggers.tryOut({ id });
    const [run] = await world.api.triggers.runs({ id });
    const [asked] = await world.settled(run?.threadId ?? "");
    expect(asked?.event).toContain("newest words");
    expect(asked?.event).not.toContain("older words");
    expect((await world.api.triggers.list())[0]?.last).toMatchObject({ status: "done", step: 0 });
    await world.api.triggers.setOn({ id, on: false });
    await expect(world.api.triggers.tryOut({ id })).rejects.toThrow("Turn it on first");
  });

  it("does not run once it was turned off while the page was still loading", async () => {
    let answer = (_: Response) => {};
    let asked = 0;
    const world = start(seen, undefined, undefined, undefined, undefined, undefined, {
      fetch: async () => {
        asked++;
        if (asked === 1) return new Response("one");
        return new Promise<Response>((resolve) => {
          answer = resolve;
        });
      },
    });
    const botId = await world.addBot("Mira");
    const fields = { kind: "page" as const, title: "Shop", task: "Tell me.", botId };
    const query = "https://shop.example/";
    const { id } = await world.api.triggers.add({ ...fields, query });
    await expect.poll(async () => (await world.api.triggers.list())[0]?.problem).toBeNull();
    await expect.poll(() => asked).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await world.api.triggers.update({ id, ...fields, query });
    await expect.poll(() => asked).toBe(2);
    await world.api.triggers.setOn({ id, on: false });
    answer(new Response("two"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await world.api.triggers.runs({ id })).toEqual([]);
  });

  it("refuses an address that is not on the web and a search for nothing", async () => {
    const world = start(seen);
    const botId = await world.addBot("Mira");
    const base = { title: "x", task: "y", botId };
    await expect(
      world.api.triggers.add({ ...base, kind: "page", query: "file:///etc/passwd" }),
    ).rejects.toThrow();
    await expect(world.api.triggers.add({ ...base, kind: "slack", query: " " })).rejects.toThrow();
  });
});

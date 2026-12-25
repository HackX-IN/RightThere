import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { scheduleTools } from "../src/schedules.ts";
import { approvals, messages, secrets } from "../src/schema.ts";
import { addBuiltins } from "../src/tool-settings.ts";
import { seal, Vault } from "../src/vault.ts";
import { HOST, start, TOKEN } from "./helpers.ts";

const quiet = async function* () {
  yield "ok";
};
const SECRET = "sk-test-value-123";

describe("access", () => {
  const { app } = start(quiet);
  const call = (headers: Record<string, string>) =>
    app.request(`http://${HOST}/rpc/bots/list`, {
      method: "POST",
      headers: { host: HOST, authorization: `Bearer ${TOKEN}`, ...headers },
    });

  it.each([
    ["the right token", {}, 200],
    ["our own page", { origin: `http://${HOST}` }, 200],
    ["no token", { authorization: "" }, 401],
    ["a wrong token", { authorization: "Bearer nope" }, 401],
    ["another website", { origin: "https://evil.example" }, 403],
    ["another host name", { host: "evil.example:8786" }, 403],
  ])("answers a request with %s", async (_, headers, status) => {
    expect((await call(headers as Record<string, string>)).status).toBe(status);
  });
});

describe("the web app", () => {
  const { services } = start(quiet);
  const dir = mkdtempSync(join(tmpdir(), "rightthere-web-"));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist", "index.html"), "the app");
  writeFileSync(join(dir, "access-token"), SECRET);
  mkdirSync(join(dir, "dist", "assets"));
  writeFileSync(join(dir, "dist", "assets", "index-a1.js"), "the script");
  writeFileSync(join(dir, "dist", "assets", "index-a1.js.br"), "small");
  const app = createApp({
    services,
    token: TOKEN,
    hosts: [HOST],
    origins: [`http://${HOST}`],
    webDir: join(dir, "dist"),
  });
  const get = (path: string, headers = {}) =>
    app.request(`http://${HOST}${path}`, { headers: { host: HOST, ...headers } });
  afterAll(() => rmSync(dir, { recursive: true }));

  it("lets a browser keep the files that never change, and nothing else", async () => {
    const cache = async (path: string) => (await get(path)).headers.get("cache-control");
    expect(await cache("/assets/index-a1.js")).toBe("private, max-age=31536000, immutable");
    expect(await cache("/")).toBe("no-store");
    expect(await cache("/assets/gone.js")).toBe("no-store");
    expect(await cache("/viewer")).toBe("no-store");
  });

  it("sends the small copy to a browser that can read it, with the same protection", async () => {
    const small = await get("/assets/index-a1.js", { "accept-encoding": "gzip, br" });
    expect(await small.text()).toBe("small");
    expect(small.headers.get("content-encoding")).toBe("br");
    expect(small.headers.get("content-type")).toMatch(/javascript/);
    expect(small.headers.get("x-content-type-options")).toBe("nosniff");
    expect(small.headers.get("content-security-policy")).toContain("script-src 'self';");
    expect(await (await get("/assets/index-a1.js")).text()).toBe("the script");
  });

  it("is served with a policy that allows only its own scripts", async () => {
    const page = await get("/");
    expect(await page.text()).toBe("the app");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self';");
    expect((await get("/", { host: "evil.example" })).status).toBe(403);
  });

  it.each(["/../access-token", "/..%2faccess-token", "/..%5caccess-token", "/%2e%2e/access-token"])(
    "does not serve files outside its folder: %s",
    async (path) => {
      expect(await (await get(path)).text()).not.toContain(SECRET);
    },
  );

  it("shows a bot-made page without our origin and without network", async () => {
    const policy = (await get("/viewer")).headers.get("content-security-policy") ?? "";
    expect(policy).toContain("sandbox allow-scripts;");
    expect(policy).not.toContain("allow-same-origin");
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain("connect-src");
  });
});

describe("secrets", () => {
  it("never leave through the API, the database or the logs", async () => {
    const { api, db, reports, vault } = start(quiet);
    await api.secrets.set({ name: "openai.key", value: SECRET });
    expect(await api.secrets.names()).toEqual(["openai.key"]);
    expect(vault.get("openai.key")).toBe(SECRET);
    expect(db.$client.serialize().includes(SECRET)).toBe(false);
    expect(reports).toEqual([]);
    const everything = JSON.stringify([await api.bots.list(), await api.threads.list()]);
    expect(everything).not.toContain(SECRET);
  });

  it("cannot be swapped between records or opened with another key", () => {
    const { db, vault } = start(quiet);
    vault.set("a", "one");
    vault.set("b", "two");
    const sealed = db.select().from(secrets).where(eq(secrets.name, "a")).get()?.sealed;
    if (!sealed) throw new Error("missing");
    db.update(secrets).set({ sealed }).where(eq(secrets.name, "b")).run();
    expect(() => vault.get("b")).toThrow();
    expect(() => new Vault(db, randomBytes(32)).get("a")).toThrow();
  });
});

describe("search", () => {
  it("finds words in messages, takes signs as they are, and shows the text around them", async () => {
    const { api, addBot, settled } = start(quiet);
    const thread = await api.threads.create({ title: "Trip", botIds: [await addBot("Remy")] });
    const send = async (text: string) => {
      await api.messages.send({ threadId: thread.id, text });
      await settled(thread.id);
    };
    await send(`${"Nothing here. ".repeat(20)}The **night train** leaves at nine.`);
    await send("The hotel gives 10% off");
    const [found, ...more] = await api.messages.search({ query: "NIGHT train" });
    expect(more).toEqual([]);
    expect(found?.excerpt).toMatch(/^….*The night train leaves at nine\.$/);
    expect(await api.messages.search({ query: "10%" })).toHaveLength(1);
    expect(await api.messages.search({ query: "h%t" })).toEqual([]);
    await expect(api.messages.search({ query: " a " })).rejects.toThrow();
  });
});

describe("backup", () => {
  const passphrase = "correct horse battery";

  it("restores everything on another PC, with secrets only when chosen", async () => {
    const source = start(quiet);
    const bot = await source.addBot("Remy", "Cook");
    const thread = await source.api.threads.create({ title: "Dinner", botIds: [bot] });
    await source.api.messages.send({ threadId: thread.id, text: "hi" });
    await source.settled(thread.id);
    await source.api.secrets.set({ name: "key", value: SECRET });
    const plain = await source.api.backup.create({ passphrase, includeSecrets: false });
    const full = await source.api.backup.create({ passphrase, includeSecrets: true });
    expect(Buffer.from(await full.arrayBuffer()).includes(SECRET)).toBe(false);

    const target = start(quiet);
    await target.addBot("Old bot");
    await target.api.backup.restore({ passphrase, file: plain });
    expect((await target.api.bots.list()).map(({ name }) => name)).toEqual(["Remy"]);
    expect((await target.api.messages.list({ threadId: thread.id })).messages).toHaveLength(2);
    expect(target.vault.names()).toEqual([]);
    await target.api.backup.restore({ passphrase, file: full });
    expect(target.vault.get("key")).toBe(SECRET);
  });

  it("gives the bots our own tools again when the backup is older than they are", async () => {
    const source = start(quiet);
    const bot = await source.addBot("Remy");
    const file = await source.api.backup.create({ passphrase, includeSecrets: false });
    const addOwn = () => addBuiltins(target.db, target.toolbox, ["schedules"]);
    const open = async () => scheduleTools(target.db, () => target.schedules);
    const parts = { addBuiltins: addOwn };
    const target: ReturnType<typeof start> = start(
      quiet,
      undefined,
      undefined,
      open,
      undefined,
      undefined,
      parts,
    );
    await target.api.backup.restore({ passphrase, file });
    expect((await target.api.tools.list()).map(({ kind, botIds }) => [kind, botIds])).toEqual([
      ["builtin", [bot]],
    ]);
  });

  it("changes nothing with a wrong passphrase or a damaged file", async () => {
    const { api, addBot } = start(quiet);
    await addBot("Remy");
    const file = await api.backup.create({ passphrase, includeSecrets: false });
    const bytes = new Uint8Array(await file.arrayBuffer());
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    const restore = (passphrase: string, file: File) => api.backup.restore({ passphrase, file });
    await expect(restore("wrong passphrase", file)).rejects.toThrow("passphrase is wrong");
    await expect(restore(passphrase, new File([bytes], "x"))).rejects.toThrow("damaged");
    await expect(restore(passphrase, new File(["hello"], "x"))).rejects.toThrow("not a RightThere");
    expect(await api.bots.list()).toHaveLength(1);
  });

  it("changes nothing when the contents do not fit this version", async () => {
    const { api, addBot } = start(quiet);
    await addBot("Remy");
    const pack = async (text: string) => {
      const salt = Buffer.alloc(16, 1);
      const cost = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
      const magic = "RightThere backup 1\n";
      const key = scryptSync(passphrase, salt, 32, cost);
      const sealed = seal(key, magic, gzipSync(text));
      return new File([new Uint8Array(Buffer.concat([Buffer.from(magic), salt, sealed]))], "x");
    };
    for (const [text, problem] of [
      ["not json", "cannot be read"],
      ['{"tables":{"bots":[{"id":"1"}]}}', "does not fit"],
      ['{"tables":{"constructor":[]}}', "newer version"],
      ['{"tables":{"bots":[{"fromTheFuture":1}]}}', "newer version"],
    ] as const) {
      const file = await pack(text);
      await expect(api.backup.restore({ passphrase, file }), text).rejects.toThrow(problem);
    }
    expect(await api.bots.list()).toHaveLength(1);
  });

  it("does not say that a running action never happened", async () => {
    const { api, db, addBot } = start(quiet);
    const botId = await addBot("Remy");
    const thread = await api.threads.create({ title: "Remy", botIds: [botId] });
    const message = db
      .insert(messages)
      .values({
        threadId: thread.id,
        author: "bot",
        authorName: "Remy",
        botId,
        text: "",
        status: "done",
      })
      .returning()
      .get();
    const asked = { messageId: message.id, threadId: thread.id, botId, source: "mail", tool: "x" };
    for (const status of ["waiting", "running"] as const) {
      db.insert(approvals)
        .values({ ...asked, status, fingerprint: "", input: {}, expiresAt: Date.now() + 60_000 })
        .run();
    }
    const file = await api.backup.create({ passphrase, includeSecrets: false });
    await api.backup.restore({ passphrase, file });
    const states = db.select({ status: approvals.status }).from(approvals).all();
    expect(states.map(({ status }) => status).sort()).toEqual(["expired", "unknown"]);
  });
});

describe("bots", () => {
  it("copies settings, skills and memory", async () => {
    const { api, addBot } = start(quiet);
    const id = await addBot("Remy", "Cook");
    await api.memories.add({ botId: id, text: "Tea" });
    const copy = await api.bots.duplicate({ id, name: "Remy 2" });
    expect((await api.bots.list())[1]).toMatchObject({ name: "Remy 2", role: "Cook" });
    expect((await api.memories.list({ botId: copy.id }))[0]?.text).toBe("Tea");
  });

  it("deletes a bot, but keeps its words in a group", async () => {
    const { api, addBot, settled } = start(quiet);
    const [ana, ben] = [await addBot("Ana"), await addBot("Ben")];
    const solo = await api.threads.create({ title: "Solo", botIds: [ana] });
    const group = await api.threads.create({ title: "Group", botIds: [ana, ben] });
    await api.messages.send({ threadId: group.id, text: "hi" });
    await settled(group.id);
    await api.bots.delete({ id: ana });
    expect((await api.threads.list()).map(({ id }) => id)).toEqual([group.id]);
    expect(solo.id).not.toBe(group.id);
    const { messages } = await api.messages.list({ threadId: group.id });
    expect(messages[1]).toMatchObject({ authorName: "Ana", botId: null, text: "ok" });
  });

  it("refuses a used name, markup in a name and an unknown provider", async () => {
    const { api, addBot } = start(quiet);
    await addBot("Remy");
    await expect(addBot("REMY")).rejects.toThrow("already used");
    await expect(addBot('A" from="Owner')).rejects.toThrow();
    await expect(addBot("OWNER")).rejects.toThrow();
    const bot = { name: "Kit", engine: "constructor", model: "x" };
    await expect(api.bots.create(bot)).rejects.toThrow("Unknown model provider");
  });
});

it("streams typing and changes", async () => {
  const { api, addBot } = start(quiet);
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [await addBot("Remy")] });
  const seen: string[] = [];
  const events = await api.events();
  const listening = (async () => {
    for await (const event of events) {
      seen.push(event.type);
      if (event.type === "typing") break;
    }
  })();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await api.messages.send({ threadId, text: "hi" });
  await listening;
  expect(seen).toContain("changed");
});

it("lists the newest message of each chat", async () => {
  const { api, addBot, settled } = start(quiet);
  const { id } = await api.threads.create({ title: "Trip", botIds: [await addBot("Mira")] });
  expect((await api.threads.list())[0]?.last).toBeNull();
  await api.messages.send({ threadId: id, text: "hello" });
  await settled(id);
  expect((await api.threads.list())[0]?.last).toMatchObject({
    author: "bot",
    authorName: "Mira",
    status: "done",
    preview: "ok",
  });
});

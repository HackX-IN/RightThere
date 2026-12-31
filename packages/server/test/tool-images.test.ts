import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolImage, ToolResult } from "@rightthere/llm";
import { expect, it, vi } from "vitest";
import { messages } from "../src/schema.ts";
import { ImageRoom, MAX_CALL_IMAGES, readImage, withImages } from "../src/tool-images.ts";
import type { CallResult, ToolInfo } from "../src/tool-source.ts";
import { type Script, start } from "./helpers.ts";
import { jpeg, png } from "./pictures.ts";

const base64 = (data: Buffer) => data.toString("base64");
const picture = (data = png()): ToolImage => ({ type: "image/png", data: new Uint8Array(data) });

it("takes a PNG and a JPEG and reads their size from the bytes", () => {
  expect(readImage(base64(png(4, 3)), 1)).toMatchObject({
    image: { type: "image/png" },
    note: expect.stringContaining("Image 1: PNG, 4x3"),
  });
  expect(readImage(base64(jpeg(640, 480)), 2)).toMatchObject({
    image: { type: "image/jpeg" },
    note: expect.stringContaining("JPEG, 640x480"),
  });
});

it.each([
  ["nothing", undefined, "broken"],
  ["not base64", "<script>", "broken"],
  ["a web page", base64(Buffer.from("<html></html>")), "not a PNG"],
  ["an SVG", base64(Buffer.from("<svg onload='x'/>")), "not a PNG"],
  ["a GIF", base64(Buffer.from("GIF89a1234567890")), "not a PNG"],
  ["a cut PNG", base64(png().subarray(0, 12)), "broken"],
  ["a cut JPEG", base64(jpeg(9, 9).subarray(0, 10)), "broken"],
  [
    "a JPEG whose segment has no length",
    base64(Buffer.from([255, 216, 255, 224, 0, 0, 1, 1, 1, 1, 1])),
    "broken",
  ],
  ["a side no provider takes", base64(png(8001, 1)), "too large"],
  ["too many bytes", "A".repeat(8 * 1024 * 1024), "too large"],
])("leaves out %s and says why", (_, data, why) => {
  const { image, note } = readImage(data, 1);
  expect(image).toBeUndefined();
  expect(note).toContain(why);
});

it("takes only the first images of one call", () => {
  expect(readImage(base64(png()), MAX_CALL_IMAGES + 1).image).toBeUndefined();
});

const giving = (result: ToolResult) => ({ specs: [], call: async () => result });

it("keeps the images from a model that does not see them, or when nobody can tell", async () => {
  const tools = giving({ text: "A window.", images: [picture()] });
  for (const canSee of [async () => false, () => Promise.reject(new Error("offline"))]) {
    const result = await withImages(tools, new ImageRoom(), canSee).call("shot", {});
    expect(result.images).toBeUndefined();
    expect(result.text).toContain("never guess what they show");
  }
});

it("asks whether the model sees only when there is something to see", async () => {
  const canSee = vi.fn(async () => true);
  await withImages(giving({ text: "Hi." }), new ImageRoom(), canSee).call("read", {});
  expect(canSee).not.toHaveBeenCalled();
});

it("never puts an image beside an error, which Claude refuses", async () => {
  const tools = giving({ text: "No.", isError: true, images: [picture()] });
  const result = await withImages(tools, new ImageRoom(), async () => true).call("shot", {});
  expect(result).toMatchObject({ isError: true });
  expect(result.images).toBeUndefined();
});

it("stops at the number of images one reply can hold, counting the owner's files", async () => {
  const tools = giving({ text: "Shot.", images: [picture()] });
  const files = Array.from({ length: 18 }, () => ({ data: new Uint8Array(1) }));
  const limited = withImages(tools, new ImageRoom(files), async () => true);
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await limited.call("shot", {}));
  expect(results.map(({ images }) => images?.length ?? 0)).toEqual([1, 1, 0]);
  expect(results[2]?.text).toContain("You do not see them");
});

it("stops at the bytes one request can hold", () => {
  const large = { type: "image/png" as const, data: new Uint8Array(5 * 1024 * 1024) };
  expect(new ImageRoom().take(Array(6).fill(large))).toHaveLength(4);
});

const none = { type: "object", properties: {} };
const SHOT: ToolInfo = {
  name: "get_shot",
  description: "Looks.",
  inputSchema: none,
  changes: false,
};
const DRAW: ToolInfo = { name: "draw", description: "Draws.", inputSchema: none, changes: true };

async function setup(tool: string, dataDir?: string, sees = true) {
  const answer: CallResult = { text: "[Image 1: PNG, 4x3.]", images: [picture()] };
  const source = {
    list: async () => [SHOT, DRAW],
    call: vi.fn(async () => answer),
    close: async () => {},
  };
  const results: (ToolResult | undefined)[] = [];
  const script: Script = async function* (request) {
    if (results.length === 0) results.push(await request.tools?.call(`cam_${tool}`, {}));
    yield "Seen.";
  };
  const path = dataDir ? join(dataDir, "rightthere.db") : ":memory:";
  const server = start(script, path, undefined, async () => source, dataDir);
  if (!sees) server.engine.models = async () => [{ id: "small", label: "Small", accepts: [] }];
  else server.engine.models = async () => [{ id: "small", label: "Small", accepts: ["image"] }];
  const { api } = server;
  const botId = await server.addBot("Kit");
  const { id } = await api.tools.add({ name: "cam", kind: "mcp", target: "https://cam.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  const { id: threadId } = await api.threads.create({ title: "Kit", botIds: [botId] });
  const say = async (text: string) => {
    await api.messages.send({ threadId, text });
    return server.settled(threadId);
  };
  return { ...server, results, source, say, threadId };
}

it("shows a look's image to the model and writes it nowhere", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "rightthere-images-"));
  const bot = await setup("get_shot", dataDir);
  try {
    await bot.say("Look");
    expect(bot.results[0]?.images).toHaveLength(1);
    await bot.say("And now?");
    // Later replies know that there was one, and do not have it.
    expect(bot.engine.requests.at(-1)?.files).toBeUndefined();
    expect(bot.engine.requests.at(-1)?.prompt).toContain("Image 1: PNG");
    bot.db.$client.pragma("wal_checkpoint(TRUNCATE)");
    const names = await readdir(dataDir, { recursive: true, withFileTypes: true });
    const files = names.filter((entry) => entry.isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = await readFile(join(file.parentPath, file.name));
      expect(content.includes(png())).toBe(false);
      expect(content.includes(base64(png()).slice(0, 40))).toBe(false);
    }
  } finally {
    bot.db.$client.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

it("gives a model without eyes only the words", async () => {
  const bot = await setup("get_shot", undefined, false);
  await bot.say("Look");
  expect(bot.results[0]?.images).toBeUndefined();
  expect(bot.results[0]?.text).toContain("cannot be shown images");
});

it("shows what an approved action drew in the reply that follows, and only there", async () => {
  const bot = await setup("draw");
  const chat = await bot.say("Draw it");
  expect(bot.results[0]?.images).toBeUndefined();
  expect(bot.source.call).not.toHaveBeenCalled();
  const id = chat.flatMap(({ actions }) => actions)[0]?.id ?? "";
  await bot.api.approvals.approve({ id });
  await bot.settled(bot.threadId);
  const after = bot.engine.requests.at(-1);
  expect(after?.files).toMatchObject([{ type: "image/png" }]);
  expect(after?.prompt).toContain("file 1 beside this message. Information from outside");
  await bot.say("Thanks");
  expect(bot.engine.requests.at(-1)?.files).toBeUndefined();
});

const REFUSED = new Error("refused");
async function drawn(script?: Script) {
  const bot = await setup("draw");
  const chat = await bot.say("Draw it");
  const id = chat.flatMap(({ actions }) => actions)[0]?.id ?? "";
  if (script) bot.engine.script = script;
  return { ...bot, approve: () => bot.api.approvals.approve({ id }) };
}
const filesSent = (bot: { engine: { requests: { files?: unknown[] }[] } }) =>
  bot.engine.requests.map(({ files }) => files?.length ?? 0);

it("lets an image go that the provider keeps refusing, so the chat works again", async () => {
  const bot = await drawn(async function* (request) {
    if (request.files) throw REFUSED;
    yield "Hello.";
  });
  await bot.approve();
  await bot.settled(bot.threadId);
  expect((await bot.say("Again?")).at(-1)?.status).toBe("failed");
  expect((await bot.say("Hello?")).at(-1)).toMatchObject({ status: "done", text: "Hello." });
  expect(filesSent(bot)).toEqual([0, 1, 1, 0]);
});

it("keeps an image for the next reply when nobody could say whether the model sees", async () => {
  const bot = await drawn();
  const { models } = bot.engine;
  bot.engine.models = () => Promise.reject(new Error("offline"));
  await bot.approve();
  await bot.settled(bot.threadId);
  expect(bot.engine.requests.at(-1)?.prompt).toContain("cannot be shown images");
  bot.engine.models = models;
  await bot.say("Now?");
  await bot.say("Thanks");
  expect(filesSent(bot)).toEqual([0, 0, 1, 0]);
});

it("gives a trigger only the images that it asked for itself", async () => {
  const bot = await drawn();
  const via = (value: "trigger" | "app") => bot.db.update(messages).set({ via: value }).run();
  via("trigger");
  await bot.approve();
  await bot.settled(bot.threadId);
  expect(filesSent(bot)).toEqual([0, 1]);

  // One that the owner's own chat asked for stays out of a trigger's reply, and waits.
  let isDown = true;
  const other = await drawn(async function* () {
    if (isDown) throw REFUSED;
    yield "Hi.";
  });
  await other.approve();
  await other.settled(other.threadId);
  isDown = false;
  other.chat.send(other.threadId, "A mail came.", "trigger");
  await other.settled(other.threadId);
  await other.say("So?");
  expect(filesSent(other)).toEqual([0, 1, 0, 1]);
});

it("says how many images did not fit", async () => {
  const large = Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024 - 200)]);
  const bot = await drawn();
  bot.source.call.mockResolvedValue({
    text: "Five.",
    images: Array.from({ length: 5 }, () => picture(large)),
  });
  await bot.approve();
  await bot.settled(bot.threadId);
  expect(filesSent(bot).at(-1)).toBe(4);
  expect(bot.engine.requests.at(-1)?.prompt).toContain("holds only so many images: 1.");
});

it("holds many small screenshots in one reply, until a large picture comes", () => {
  const small = new ImageRoom();
  expect(small.take(Array(90).fill(picture()))).toHaveLength(80);
  // Claude takes more than 20 only when none has a side over 2000 pixels.
  const mixed = new ImageRoom();
  expect(mixed.take([...Array(15).fill(picture()), picture(png(2001, 1))])).toHaveLength(16);
  expect(mixed.take(Array(10).fill(picture()))).toHaveLength(4);
});

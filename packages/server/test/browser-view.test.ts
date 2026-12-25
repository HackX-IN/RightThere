import { EventEmitter, once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { BrowserTools } from "../src/browser.ts";
import { BROWSER_PATH, BrowserViews } from "../src/browser-view.ts";

const session = Object.assign(new EventEmitter(), {
  send: vi.fn(async () => {}),
  detach: vi.fn(async () => {}),
});
const page = {
  url: () => "https://example.com/",
  title: async () => "Example",
  viewportSize: () => ({ width: 1000, height: 500 }),
  screenshot: async () => Buffer.from("first picture"),
  context: () => ({ newCDPSession: async () => session }),
  mouse: {
    move: vi.fn(async () => {}),
    down: vi.fn(async () => {}),
    up: vi.fn(),
    wheel: vi.fn(),
  },
  keyboard: {
    down: vi.fn(async () => {}),
    up: vi.fn(),
    insertText: vi.fn(async () => {}),
  },
  goto: vi.fn(async () => {}),
};
const release = vi.fn();
const tools = {
  changes: new EventEmitter(),
  showing: vi.fn(async () => page),
  start: vi.fn(async () => {}),
  hold: vi.fn(() => release),
  used: vi.fn(),
  watch: vi.fn(() => () => {}),
};

let views: BrowserViews;
let server: ReturnType<typeof createServer>;
let host: string;
beforeEach(async () => {
  vi.clearAllMocks();
  views = new BrowserViews(tools as unknown as BrowserTools);
  server = createServer();
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) =>
    views.upgrade(request, socket, head, {
      hosts: [host],
      origins: [`http://${host}`],
    }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => {
  views.close();
  server.close();
});

const connect = (origin = `http://${host}`) =>
  new WebSocket(`ws://${host}${BROWSER_PATH}`, { origin });

async function view() {
  const client = connect();
  const texts: Record<string, unknown>[] = [];
  const pictures: string[] = [];
  client.on("message", (data, isBinary) => {
    if (isBinary) pictures.push(String(data));
    else texts.push(JSON.parse(String(data)));
  });
  await once(client, "open");
  client.send(views.ticket("bot"));
  const say = (input: unknown) => client.send(JSON.stringify(input));
  await vi.waitFor(() => expect(texts).toHaveLength(1));
  return { client, say, texts, pictures };
}

it("shows the page to whoever holds a ticket, and only once per ticket", async () => {
  const { pictures, texts } = await view();
  expect(texts[0]).toMatchObject({
    type: "page",
    address: "https://example.com/",
    control: false,
  });
  expect(pictures).toEqual(["first picture"]);

  const ticket = views.ticket("bot");
  const first = connect();
  await once(first, "open");
  first.send(ticket);
  await once(first, "message");
  for (const wrong of [ticket, "made-up", ""]) {
    const client = connect();
    await once(client, "open");
    client.send(wrong);
    expect((await once(client, "close"))[0]).toBe(4401);
  }
});

it("refuses other websites", async () => {
  const client = connect("https://evil.example");
  const [error] = await once(client, "error");
  expect(String(error)).toContain("403");
});

it("ignores clicks and keys until the owner takes over", async () => {
  const { say, texts } = await view();
  say({ type: "down", x: 0.5, y: 0.5, button: "left", clicks: 1 });
  say({ type: "keydown", key: "a" });
  say({ type: "control", on: true });
  await vi.waitFor(() => expect(texts.at(-1)).toMatchObject({ control: true }));
  expect(page.mouse.down).not.toHaveBeenCalled();
  expect(page.keyboard.down).not.toHaveBeenCalled();

  say({ type: "down", x: 0.5, y: 0.5, button: "left", clicks: 1 });
  await vi.waitFor(() => expect(page.mouse.down).toHaveBeenCalledOnce());
  expect(page.mouse.move).toHaveBeenCalledWith(500, 250);
});

it("gives the browser back to the bot when the owner hands it back or is gone", async () => {
  const one = await view();
  one.say({ type: "control", on: true });
  one.say({ type: "control", on: false });
  await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
  const two = await view();
  two.say({ type: "control", on: true });
  await vi.waitFor(() => expect(two.texts.at(-1)).toMatchObject({ control: true }));
  two.client.terminate();
  await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(2));
});

it("opens no address that is not on the web", async () => {
  const { say, texts } = await view();
  say({ type: "control", on: true });
  say({ type: "go", address: "file:///C:/Windows/win.ini" });
  await vi.waitFor(() => expect(texts.at(-1)).toMatchObject({ type: "problem" }));
  expect(page.goto).not.toHaveBeenCalled();
});

it.each([
  "no json",
  JSON.stringify({ type: "run", code: "1" }),
  JSON.stringify({ type: "down", x: 7, y: 0, button: "left", clicks: 1 }),
])("hangs up on input it does not know: %s", async (input) => {
  const { client } = await view();
  client.send(input);
  expect((await once(client, "close"))[0]).toBe(4400);
});

import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createApp } from "./app.ts";
import { sign, verifyInitData } from "./init-data.ts";

const TOKEN = "test-token";
const OWNER = 42;
const ORIGIN = "https://example.test";
const seconds = () => Math.floor(Date.now() / 1000);

function signed(user: unknown = { id: OWNER }, date = seconds(), token = TOKEN): string {
  const fields = new URLSearchParams({ auth_date: String(date), user: JSON.stringify(user) });
  fields.set("hash", sign(fields, token).toString("hex"));
  return fields.toString();
}

describe("verifyInitData", () => {
  it("accepts recent data signed for our bot", () => {
    expect(verifyInitData(signed(), TOKEN)).toBe(OWNER);
  });

  it.each([
    ["empty data", ""],
    ["another bot's signature", signed(undefined, undefined, "other")],
    ["old data", signed(undefined, seconds() - 301)],
    ["data from the future", signed(undefined, seconds() + 120)],
    ["a changed user", signed().replace("42", "43")],
    ["an added field", `${signed()}&x=1`],
    ["a repeated field", `${signed()}&auth_date=1`],
    ["a user without a numeric ID", signed({ id: "42" })],
  ])("refuses %s", (_name, data) => {
    expect(verifyInitData(data, TOKEN)).toBeUndefined();
  });

  it("refuses everything when the bot token is missing", () => {
    expect(verifyInitData(signed(undefined, undefined, ""), "")).toBeUndefined();
  });
});

describe("audio socket", () => {
  let server: Server;
  let url: string;

  beforeEach(async () => {
    server = createApp({
      botToken: TOKEN,
      allowedUserId: OWNER,
      origin: ORIGIN,
      report: () => {},
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/audio`;
  });
  afterEach(() => server.close());

  async function connect(firstMessage: string | Buffer) {
    const socket = new WebSocket(url, { origin: ORIGIN });
    await once(socket, "open");
    socket.send(firstMessage);
    return socket;
  }

  it("returns the owner's recording", async () => {
    const socket = await connect(signed());
    expect(String((await once(socket, "message"))[0])).toBe("ready");
    socket.send(Buffer.from([1, 2]));
    socket.send(Buffer.from([3, 4]));
    socket.send("end");
    expect((await once(socket, "message"))[0]).toEqual(Buffer.from([1, 2, 3, 4]));
    socket.close();
  });

  it.each([
    ["a stranger", signed({ id: 7 })],
    ["unsigned data", "user=42"],
    ["audio before signing in", Buffer.from([1, 2])],
  ])("refuses %s", async (_name, message) => {
    const socket = await connect(message);
    expect((await once(socket, "close"))[0]).toBe(4401);
  });

  it("refuses another website", async () => {
    const socket = new WebSocket(url, { origin: "https://evil.test" });
    const [error] = await once(socket, "error");
    expect(String(error)).toContain("403");
  });

  it("stops an oversized recording", async () => {
    const socket = await connect(signed());
    await once(socket, "message");
    for (let i = 0; i < 4; i++) socket.send(Buffer.alloc(200_000));
    expect((await once(socket, "close"))[0]).toBe(4413);
  });
});

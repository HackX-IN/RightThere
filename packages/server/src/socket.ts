import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { WebSocket } from "ws";

export interface Allowed {
  hosts: string[];
  origins: string[];
}

/** Any website can try to open a socket to this computer. Only our own page may. */
export function isOwnPage(request: IncomingMessage, path: string, allowed: Allowed): boolean {
  const { host = "", origin = "" } = request.headers;
  return (
    request.url === path &&
    allowed.hosts.includes(host) &&
    allowed.origins.includes(origin) &&
    new URL(origin).host === host
  );
}

/** Turns a request away. The other side may be gone already, and that must not end the server. */
export function refuse(socket: Duplex): void {
  socket.on("error", () => socket.destroy());
  socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
}

/** Notices a page that is gone without a goodbye, such as a phone that lost its network. */
export function keepAlive(client: WebSocket, everyMs = 30_000): void {
  let missed = 0;
  const timer = setInterval(() => {
    if (missed++ >= 2) return client.terminate();
    client.ping();
  }, everyMs);
  client.on("pong", () => {
    missed = 0;
  });
  client.once("close", () => clearInterval(timer));
}

export function toFloats(bytes: Buffer): Float32Array {
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2) / 32_768;
  return samples;
}

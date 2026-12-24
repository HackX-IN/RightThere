import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { type WebSocket, WebSocketServer } from "ws";
import { verifyInitData } from "./init-data.ts";

export const CLIP_SECONDS = 4;
const MAX_CLIP_BYTES = 2 * 48_000 * (CLIP_SECONDS + 2);
const SIGN_IN_MS = 5_000;
const SESSION_MS = 60_000;

const FILES: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/client.js": ["client.js", "text/javascript; charset=utf-8"],
};

const HEADERS = {
  "content-security-policy":
    "default-src 'none'; script-src 'self' https://telegram.org; style-src 'unsafe-inline'; connect-src 'self'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
};

export interface AppOptions {
  botToken: string;
  allowedUserId: number;
  /** The only site allowed to open the audio socket, for example https://pc.tailnet.ts.net. */
  origin: string;
  report: (line: string) => void;
}

/** Serves the test page. The page holds nothing private; audio needs a sign-in from Telegram. */
export function createApp(options: AppOptions): Server {
  const server = createServer(async (request, response) => {
    const file = request.method === "GET" ? FILES[request.url?.split("?")[0] ?? ""] : undefined;
    if (!file) return response.writeHead(404, HEADERS).end();
    try {
      const body = await readFile(join(import.meta.dirname, file[0]));
      response.writeHead(200, { ...HEADERS, "content-type": file[1] }).end(body);
    } catch {
      response.writeHead(500, HEADERS).end();
    }
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/audio" || request.headers.origin !== options.origin) {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => handleClient(client, options));
  });
  return server;
}

function handleClient(client: WebSocket, options: AppOptions): void {
  let signedIn = false;
  let size = 0;
  const chunks: Buffer[] = [];
  const signInTimer = setTimeout(() => signedIn || client.close(4401), SIGN_IN_MS);
  const sessionTimer = setTimeout(() => client.close(4408), SESSION_MS);

  client.on("error", () => client.terminate());
  client.on("close", () => {
    clearTimeout(signInTimer);
    clearTimeout(sessionTimer);
  });
  client.on("message", (data, isBinary) => {
    const bytes = data as Buffer;
    if (!signedIn) {
      const user = isBinary ? undefined : verifyInitData(bytes.toString("utf8"), options.botToken);
      if (user !== options.allowedUserId) {
        options.report("Refused a visitor.");
        client.close(4401);
        return;
      }
      signedIn = true;
      client.send("ready");
      return;
    }
    if (isBinary) {
      size += bytes.length;
      if (size > MAX_CLIP_BYTES) return client.close(4413);
      chunks.push(bytes);
      return;
    }
    if (bytes.toString("utf8") !== "end") return client.close(4400);
    const clip = Buffer.concat(chunks.splice(0));
    size = 0;
    options.report(`Heard ${clip.length / 2} samples, loudness ${loudness(clip).toFixed(4)}.`);
    client.send(clip);
  });
}

/** Loudness of 16-bit samples, from 0 for silence to 1. */
function loudness(clip: Buffer): number {
  const samples = Math.floor(clip.length / 2);
  let sum = 0;
  for (let i = 0; i < samples; i++) sum += (clip.readInt16LE(i * 2) / 32_768) ** 2;
  return samples ? Math.sqrt(sum / samples) : 0;
}

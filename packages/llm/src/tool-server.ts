import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Tools } from "./engine.ts";
import { asObject, parseObject, TOOL_FAILED } from "./parse.ts";

const MAX_BODY_BYTES = 2_000_000;

export interface ToolServer {
  url: string;
  token: string;
  close(): void;
}

/**
 * Offers one run's tools to a CLI as an MCP server on this computer. It lives as long as the run,
 * and its token keeps other programs out. It is the small part of MCP that a client needs to list
 * and call tools: https://modelcontextprotocol.io/specification
 */
export async function startToolServer(tools: Tools): Promise<ToolServer> {
  const token = randomBytes(32).toString("base64url");
  const expected = Buffer.from(`Bearer ${token}`);
  const server = createServer(async (request, response) => {
    const given = Buffer.from(request.headers.authorization ?? "");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return response.writeHead(401).end();
    }
    if (request.method !== "POST") return response.writeHead(405).end();
    const message = parseObject((await readBody(request)) ?? "");
    if (!message) return response.writeHead(400).end();
    if (message.id === undefined) return response.writeHead(202).end();
    const answer = await respond(message, tools);
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...answer }));
  });
  // A call can wait for a slow tool. The run's own limits end it.
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    token,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

async function respond(message: Record<string, unknown>, tools: Tools) {
  const params = asObject(message.params);
  switch (message.method) {
    case "initialize":
      return {
        result: {
          protocolVersion: params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "rightthere", version: "0.0.0" },
        },
      };
    case "ping":
      return { result: {} };
    case "tools/list":
      return { result: { tools: tools.specs } };
    case "tools/call": {
      // A rejection here would have nobody to catch it, and would end the whole server.
      const { text, isError } = await Promise.resolve()
        .then(() => tools.call(String(params?.name), params?.arguments ?? {}))
        .catch(() => TOOL_FAILED);
      return { result: { content: [{ type: "text", text }], isError: isError === true } };
    }
    default:
      return { error: { code: -32601, message: "Not supported." } };
  }
}

async function readBody(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return undefined;
      chunks.push(chunk);
    }
  } catch {
    return undefined;
  }
  return Buffer.concat(chunks).toString("utf8");
}

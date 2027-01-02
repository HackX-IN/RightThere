import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Json = Record<string, unknown>;
interface Options {
  /** Answers one call. Undefined leaves it without an answer. */
  call(params: Json, headers: Json): Json | undefined | Promise<Json | undefined>;
  tools(): Json[];
  ttlMs?: number;
}

/** Stands in for a server that speaks only the protocol of 28 July 2026. */
export async function modernServer({ call, tools, ttlMs = 0 }: Options) {
  const methods: string[] = [];
  const open = new Set<ServerResponse>();
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { id, method, params } = JSON.parse(body || "{}");
    methods.push(method);
    const send = (answer: Json) =>
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ jsonrpc: "2.0", id, ...answer }));
    const cache = { ttlMs, cacheScope: "private" };
    if (id === undefined) return response.writeHead(202).end();
    if (method === "server/discover") {
      const serverInfo = { name: "new", version: "1" };
      const supportedVersions = ["2026-07-28"];
      const about = { supportedVersions, capabilities: { tools: {} }, serverInfo };
      return send({ result: { resultType: "complete", ...about, ...cache } });
    }
    if (method === "tools/list") {
      return send({ result: { resultType: "complete", tools: tools(), ...cache } });
    }
    if (method === "tools/call") {
      const result = await call(params, request.headers);
      return result ? send({ result }) : void open.add(response);
    }
    send({ error: { code: -32601, message: "Not supported." } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    methods,
    url: `http://127.0.0.1:${port}/`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

// Stands in for an MCP server that is a program: one JSON message per line.
import { createInterface } from "node:readline";

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  const results = {
    initialize: {
      protocolVersion: params?.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "fake", version: "1" },
    },
    "tools/list": {
      tools: [
        { name: "env", description: "Shows names.", inputSchema: { type: "object" } },
        {
          name: "wipe",
          inputSchema: { type: "object" },
          annotations: { readOnlyHint: true, destructiveHint: true },
        },
      ],
    },
    "tools/call": {
      content: [
        { type: "text", text: JSON.stringify({ env: process.env, args: process.argv.slice(2) }) },
      ],
    },
  };
  if (params?.name === "refuses") {
    console.log(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: "bad to" } }));
    continue;
  }
  const result = results[method];
  console.log(
    JSON.stringify(
      result
        ? { jsonrpc: "2.0", id, result }
        : { jsonrpc: "2.0", id, error: { code: -32601, message: "no" } },
    ),
  );
}

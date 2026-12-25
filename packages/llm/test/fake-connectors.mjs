// Stands in for the `claude` program that keeps the connected apps.
import { createInterface } from "node:readline";

let looks = 0;
const answer = (request_id, response) =>
  console.log(JSON.stringify({ type: "control_response", response: { request_id, ...response } }));

for await (const line of createInterface({ input: process.stdin })) {
  const { request_id, request } = JSON.parse(line);
  if (request.subtype === "initialize") answer(request_id, { subtype: "success", response: {} });
  if (request.subtype === "mcp_status") {
    looks++;
    const tools = [{ name: "list_labels" }, { name: "send_message" }, { name: "stop" }];
    const mcpServers = [
      { name: "claude.ai Gmail", status: looks > 1 ? "connected" : "pending", tools },
      { name: "claude.ai Google Drive", status: "needs-auth" },
      { name: "somebody's own server", status: "connected", tools },
    ];
    answer(request_id, { subtype: "success", response: { mcpServers } });
  }
  if (request.subtype === "mcp_call") {
    if (request.tool.endsWith("__stop")) process.exit(1);
    if (request.arguments.to === "slow") await new Promise((done) => setTimeout(done, 200));
    if (request.arguments.to === "nobody") {
      answer(request_id, { subtype: "error", error: "No such address" });
    } else {
      const content = JSON.stringify({ tool: request.tool, args: request.arguments });
      answer(request_id, { subtype: "success", response: { content } });
    }
  }
}

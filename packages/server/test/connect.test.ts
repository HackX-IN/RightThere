import { expect, it } from "vitest";
import { COMPOSIO } from "../src/app-catalog.ts";
import { toolSources, tools } from "../src/schema.ts";
import { ToolSettings } from "../src/tool-settings.ts";
import { everyTime, onlyLooks } from "../src/toolbox.ts";
import { start } from "./helpers.ts";

const reply = async function* () {
  yield "Reply.";
};

function setup() {
  const world = start(reply);
  const { db, vault, toolbox, signIns } = world;
  const settings = new ToolSettings(db, vault, toolbox, signIns, "none");
  const add = (name: string, kind: "mcp" | "claude", target: string) =>
    db.insert(toolSources).values({ name, kind, target }).returning().get().id;
  return { ...world, settings, add };
}

it("answers connected for a Composio that already has its tools, and adds no second one", async () => {
  const { db, settings, add } = setup();
  const id = add("composio", "mcp", COMPOSIO.address);
  db.insert(tools)
    .values({
      sourceId: id,
      name: "COMPOSIO_SEARCH_TOOLS",
      description: "Search.",
      inputSchema: {},
      changes: false,
      fingerprint: "one",
    })
    .run();
  expect(await settings.connect("http://localhost")).toEqual({ state: "connected", id });
  expect(settings.list()).toHaveLength(1);
});

it("refuses a foreign address to come back to, and the reading shortcut for other services", async () => {
  const { api, settings } = setup();
  await expect(api.tools.connect({ origin: "https://evil.example" })).rejects.toThrow();
  const { id } = await api.tools.add({ name: "x", kind: "mcp", target: "https://x.example" });
  await expect(settings.allowReading(id)).rejects.toThrow("each tool");
});

it("disconnects the apps that were connected directly, once, with their sign-ins", async () => {
  const { settings, vault, add } = setup();
  const gone = [
    add("gmail", "claude", "gmail"),
    add("clickup_work", "mcp", "https://mcp.clickup.com/mcp"),
  ];
  for (const id of gone) vault.set(`tool.${id}.tokens`, "{}");
  add("mine", "mcp", "https://mcp.clickup.com/mcp");
  add("composio", "mcp", COMPOSIO.address);
  await settings.retireDirect();
  expect(settings.list().map(({ name }) => name)).toEqual(["mine", "composio"]);
  expect(vault.names().filter((name) => name.endsWith(".tokens"))).toEqual([]);

  // What the owner adds by hand afterwards is theirs to keep.
  add("notion", "mcp", "https://mcp.notion.com/mcp");
  await settings.retireDirect();
  expect(settings.list()).toHaveLength(3);
});

it("asks every time for a tool that runs any action, and judges its names as before", () => {
  const composio = { kind: "mcp", name: "composio", target: COMPOSIO.address };
  expect(everyTime(composio, "COMPOSIO_MULTI_EXECUTE_TOOL")).toBe(true);
  expect(everyTime(composio, "COMPOSIO_REMOTE_WORKBENCH")).toBe(true);
  expect(everyTime(composio, "COMPOSIO_SEARCH_TOOLS")).toBe(false);
  expect(everyTime({ ...composio, target: "https://other.example" }, "execute")).toBe(false);
  expect(onlyLooks({ source: "composio", tool: "COMPOSIO_SEARCH_TOOLS" })).toBe(true);
  expect(onlyLooks({ source: "composio", tool: "COMPOSIO_MANAGE_CONNECTIONS" })).toBe(false);
});

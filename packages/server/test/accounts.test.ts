import { expect, test } from "vitest";
import { accountOf, appIdOf } from "../src/app-catalog.ts";
import { everyTime, onlyLooks } from "../src/toolbox.ts";

test("a second account of an app keeps the app's rules and shows its own name", () => {
  expect(appIdOf("calendar_work")).toBe("calendar");
  expect(accountOf("calendar_work")).toBe("work");
  expect(accountOf("calendar")).toBe("");
  expect(appIdOf("calendars")).toBe("calendars");
  expect(onlyLooks({ source: "clickup_work", tool: "clickup_get_task" })).toBe(true);
  expect(onlyLooks({ source: "clickup_work", tool: "clickup_create_task" })).toBe(false);
});

test("a tool that runs any action is asked about every time", () => {
  const composio = { kind: "mcp", name: "composio", target: "https://connect.composio.dev/mcp" };
  expect(everyTime(composio, "COMPOSIO_MULTI_EXECUTE_TOOL")).toBe(true);
  expect(everyTime(composio, "COMPOSIO_REMOTE_WORKBENCH")).toBe(true);
  expect(everyTime(composio, "COMPOSIO_SEARCH_TOOLS")).toBe(false);
  expect(everyTime({ ...composio, target: "https://other.example" }, "execute")).toBe(false);
});

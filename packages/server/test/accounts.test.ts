import { expect, test } from "vitest";
import { accountOf, appIdOf } from "../src/app-catalog.ts";
import { onlyLooks } from "../src/toolbox.ts";

test("a second account of an app keeps the app's rules and shows its own name", () => {
  expect(appIdOf("calendar_work")).toBe("calendar");
  expect(accountOf("calendar_work")).toBe("work");
  expect(accountOf("calendar")).toBe("");
  expect(appIdOf("calendars")).toBe("calendars");
  expect(onlyLooks({ source: "clickup_work", tool: "clickup_get_task" })).toBe(true);
  expect(onlyLooks({ source: "clickup_work", tool: "clickup_create_task" })).toBe(false);
});

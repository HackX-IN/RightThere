import { expect, it } from "vitest";
import type { ToolSource } from "../../server/src/tool-source.ts";
import { composer, log, openApp } from "./world.ts";

it("shows a tool beside the chat while it runs, without taking the keyboard", async () => {
  let finish = () => {};
  const source: ToolSource = {
    list: async () => [
      {
        name: "look_up",
        description: "Looks something up.",
        inputSchema: { type: "object", properties: { query: { type: "string" } } },
        changes: false,
      },
    ],
    call: async () => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return { text: "Track 4." };
    },
    close: async () => finish(),
  };
  const { api, ids, page } = await openApp({
    source,
    reply: async function* ({ tools }) {
      await tools?.call("trains_look_up", { query: "Vienna tonight" });
      await tools?.call("trains_look_up", { query: "Prague tonight" });
      yield "It leaves from track 4.";
    },
  });
  const { id } = await api.tools.add({ name: "trains", kind: "mcp", target: "https://a.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  await api.tools.setRule({ id, tool: "look_up", rule: "allow" });

  await composer(page).fill("When does it leave?");
  await page.keyboard.press("Enter");
  const steps = page.getByRole("list", { name: "Steps" });
  await steps.locator("summary", { hasText: "Vienna tonight" }).waitFor();
  await page.getByRole("button", { name: "Live work, a tool is running" }).waitFor();
  // Someone who writes the next message goes on writing.
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA");

  await page.getByRole("button", { name: "Close panel" }).click();
  finish();
  await expect
    .poll(async () => (await api.work.list({ threadId: ids.Kit?.threadId ?? "" })).length)
    .toBe(2);
  // Closed is closed, for the rest of this reply.
  await expect.poll(() => steps.count()).toBe(0);
  finish();
  await log(page).getByText("It leaves from track 4.").waitFor();
  await page.getByRole("button", { name: "Live work" }).click();
  await steps.locator("summary", { hasText: "Vienna tonight" }).click();
  await steps.getByText("Track 4.").last().waitFor();
});

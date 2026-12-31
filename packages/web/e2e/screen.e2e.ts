import { expect, it } from "vitest";
import { fakeWindow } from "../../server/test/fake-window.ts";
import { log, type Options, openApp, say } from "./world.ts";

/** A bot that draws two lines, and whose owner can take the mouse in between. */
async function withPaint(size: Options = {}) {
  const window = fakeWindow();
  const line = (x: number) => ({
    ...{ start_coordinate: [x, 100], coordinate: [x, 200] },
    element: "the canvas",
  });
  let turn = 0;
  const reply: Options["reply"] = async function* ({ tools }) {
    if (++turn === 1) {
      await tools?.call("screen_use_window", { program: "Paint", reason: "Draw the box you want" });
      yield "May I?";
      return;
    }
    await tools?.call("screen_left_click_drag", line(10));
    await tools?.call("screen_left_click_drag", line(40));
    yield "The box is there.";
  };
  const parts = {
    ...{ askApps: window.askApps, hands: window.hands },
    controlTimes: { quietMs: 1, settleMs: 1000 },
  };
  const app = await openApp({ reply, parts, ...size });
  const { api, ids, db, toolbox } = app;
  const { addBuiltins } = await import("../../server/src/tool-settings.ts");
  await addBuiltins(db, toolbox, ["screen"]);
  const id = toolbox.sources().find(({ target }) => target === "screen")?.id ?? "";
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  await app.page.reload();
  await say(app.page, "Draw a box");
  const card = app.page.getByRole("region", { name: "Waiting for your approval" });
  await card.getByText("Let Kit use “Untitled - Paint” for this task?").waitFor();
  const bar = app.page.getByRole("region", { name: "Your mouse and keyboard" });
  return { ...app, window, card, bar };
}

it("the owner allows one window, takes the mouse back, and lets the bot go on", async () => {
  const { page, window, card, bar } = await withPaint();
  await card.getByText("Draw the box you want").waitFor();
  expect(window.done).toEqual([]);
  expect(await card.getByRole("button", { name: /Always/ }).count()).toBe(0);
  let first = true;
  window.during = () => {
    if (first) window.touch();
    first = false;
  };
  await card.getByRole("button", { name: "Allow for this task" }).click();
  await bar.getByText("paused, because you took over").waitFor();
  expect(window.acts()).toHaveLength(1);
  await bar.getByRole("button", { name: "Resume" }).click();
  await log(page).getByText("The box is there.").waitFor();
  expect(window.acts()).toHaveLength(3);
  await expect.poll(() => bar.count()).toBe(0);
});

it("the owner stops a paused task, and reads that in the chat", async () => {
  const { page, window, card, bar } = await withPaint({ width: 900 });
  window.during = () => window.touch();
  await card.getByRole("button", { name: "Allow for this task" }).click();
  await bar.getByRole("button", { name: "Stop" }).click();
  await log(page).getByText("You stopped this task").waitFor();
  expect(await bar.count()).toBe(0);
  expect(window.acts()).toHaveLength(1);
});

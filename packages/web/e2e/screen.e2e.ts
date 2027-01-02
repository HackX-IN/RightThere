import { expect, it } from "vitest";
import { Apps, type AskApps } from "../../server/src/apps.ts";
import { REVIEW_SYSTEM, STEPS_SYSTEM } from "../../server/src/auto.ts";
import { fakeWindow } from "../../server/test/fake-window.ts";
import { judgeAction, judgeSteps } from "../../server/test/helpers.ts";
import { log, type Options, openApp, say } from "./world.ts";

/** A bot that draws two lines, and whose owner can take the mouse in between. */
async function withPaint(size: Options = {}) {
  const window = fakeWindow();
  const line = (x: number) => ({
    ...{ start_coordinate: [x, 100], coordinate: [x, 200] },
    element: "the canvas",
  });
  let turn = 0;
  const reply: Options["reply"] = async function* ({ tools, system, prompt }) {
    if (system === STEPS_SYSTEM) return yield judgeSteps(prompt);
    if (system === REVIEW_SYSTEM) return yield judgeAction(prompt);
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

it("the owner allows a program once, and is asked again only before something is sent", async () => {
  const pressed: string[] = [];
  const names = ["Six", "Send result"];
  const askApps: AskApps = async ({ action, name }) => {
    if (action === "windows") {
      return { windows: [{ id: "7", title: "Counter", path: "C:\\Apps\\Counter.exe" }] };
    }
    if (action === "startable") return { programs: [{ name: "Counter", id: "Counter" }] };
    if (action === "read") {
      const part = { depth: 0, kind: "Button", value: null, states: [] };
      return { parts: names.map((one, at) => ({ ...part, ref: `1.${at}`, name: one })) };
    }
    if (action === "click") pressed.push(String(name));
    return { done: true };
  };
  let turn = 0;
  const reply: Options["reply"] = async function* ({ tools, system, prompt }) {
    if (system === STEPS_SYSTEM) return yield judgeSteps(prompt);
    if (system === REVIEW_SYSTEM) return yield judgeAction(prompt);
    if (++turn === 1) {
      await tools?.call("apps_windows", { program: "Counter" });
      return yield "May I?";
    }
    if (turn > 2) return yield "It is sent.";
    const window = { window: "7", title: "Counter" };
    await tools?.call("apps_read", window);
    await tools?.call("apps_click", { ...window, ref: "1.0", name: "Six" });
    await tools?.call("apps_click", { ...window, ref: "1.1", name: "Send result" });
    yield "One more question.";
  };
  const { page, api, ids, db, toolbox } = await openApp({
    reply,
    source: new Apps(askApps),
    width: 900,
  });
  const { addBuiltins } = await import("../../server/src/tool-settings.ts");
  await addBuiltins(db, toolbox, ["apps"]);
  const id = toolbox.sources().find(({ target }) => target === "apps")?.id ?? "";
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  await page.reload();
  await say(page, "Count to six");
  const card = page.getByRole("region", { name: "Waiting for your approval" });
  await card.getByText("find the window of “Counter”").waitFor();
  await card.getByRole("button", { name: "Allow for this task" }).click();
  await card.getByText("press “Send result” in “Counter”").waitFor();
  expect(pressed).toEqual(["Six"]);
  expect(await card.getByRole("button", { name: "Allow for this task" }).count()).toBe(0);
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect.poll(() => pressed).toEqual(["Six", "Send result"]);
});

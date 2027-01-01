import type { ToolResult } from "@rightthere/llm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Apps, type AskApps } from "../src/apps.ts";
import { Guide, type Highlight, plainLabel } from "../src/guide.ts";
import { addBuiltins } from "../src/tool-settings.ts";
import { fakeWindow } from "./fake-window.ts";
import { type Script, start } from "./helpers.ts";

const window = { window: "1", title: "Letter" };
const save = { ...window, ref: "4.1", name: "Save", label: "Save button" };

/** A program with one button, whose place the test can take away. */
function letters(place: Awaited<ReturnType<AskApps>> = { bounds: [10, 20, 80, 24] }) {
  const asked: string[] = [];
  const ask: AskApps = async ({ action }) => {
    asked.push(action);
    const path = "C:\\Letters\\letters.exe";
    if (action === "windows") {
      return { windows: ["1", "2"].map((id) => ({ id, title: "Letter", path })) };
    }
    if (action === "place") return place;
    const part = { depth: 0, kind: "Button", value: null, states: [] };
    return action === "read" ? { parts: [{ ...part, ref: "4.1", name: "Save" }] } : { done: true };
  };
  return { asked, ask };
}

describe("pointing at a part of a program", () => {
  const setUp = (place?: Awaited<ReturnType<AskApps>>) => {
    const { asked, ask } = letters(place);
    const shown: Highlight[] = [];
    const apps = new Apps(ask, undefined, undefined, async (one) => void shown.push(one));
    const call = (tool: string, input: object, botId = "a", threadId = "t") =>
      apps.call(tool, { ...input }, undefined, botId, false, threadId);
    return { apps, asked, shown, call };
  };
  afterEach(() => void vi.useRealTimers());

  it("shows where it is and presses nothing", async () => {
    const { asked, shown, call } = setUp();
    await call("read", window);
    expect((await call("point", save)).text).toContain("Nothing was clicked");
    expect(shown).toEqual([{ botId: "a", box: [10, 20, 80, 24], label: "Save button" }]);
    expect(asked).not.toContain("click");
  });

  it("refuses a part that is not in what this bot read last, in this chat", async () => {
    const { asked, shown, call } = setUp();
    await expect(call("point", save)).rejects.toThrow(/Read this window first/);
    await call("read", window);
    await expect(call("point", { ...save, ref: "9.9" })).rejects.toThrow(/no such part/);
    await expect(call("point", { ...save, name: "Send" })).rejects.toThrow(/no such part/);
    await expect(call("point", { ...save, window: "2" })).rejects.toThrow(/Read this window/);
    await expect(call("point", save, "b")).rejects.toThrow(/Read this window first/);
    await expect(call("point", save, "a", "other")).rejects.toThrow(/Read this window first/);
    expect(shown).toEqual([]);
    expect(asked).not.toContain("place");
  });

  it("forgets what it read after a quarter of an hour", async () => {
    vi.useFakeTimers();
    const { call } = setUp();
    await call("read", window);
    vi.advanceTimersByTime(16 * 60_000);
    await expect(call("point", save)).rejects.toThrow(/Read this window first/);
  });

  it("says why when the part cannot be seen now", async () => {
    const { shown, call } = setUp({ refused: "Another window lies over this part." });
    await call("read", window);
    await expect(call("point", save)).rejects.toThrow(/lies over/);
    expect(shown).toEqual([]);
  });

  it("is not offered where there is no screen", async () => {
    const names = (await new Apps(letters().ask).list()).map(({ name }) => name);
    expect(names).not.toContain("point");
  });
});

describe("the gate", () => {
  type Use = (name: string, input: object) => Promise<ToolResult | undefined>;

  /** A bot with one of our own parts, and replies that do what the test wants. */
  async function setUp(target: "apps" | "screen", turns: ((use: Use) => Promise<void>)[] = []) {
    const shown: Highlight[] = [];
    const point = async (one: Highlight) => void shown.push(one);
    const paint = fakeWindow();
    const script: Script = async function* ({ tools }) {
      await turns.shift()?.(async (name, input) => tools?.call(name, input));
      yield "Ok.";
    };
    const apps = new Apps(letters().ask, undefined, undefined, point);
    const world = start(script, undefined, undefined, async () => apps, undefined, undefined, {
      ...{ askApps: paint.askApps, hands: paint.hands, controlTimes: { quietMs: 1 }, point },
    });
    await addBuiltins(world.db, world.toolbox, [target]);
    const fields = { engine: "fake", model: "sonnet" };
    const { id: botId } = await world.api.bots.create({ name: "Kit", ...fields });
    await world.api.bots.setPermission({ id: botId, permission: "auto" });
    const [source] = world.toolbox.sources();
    await world.api.tools.setBot({ id: source?.id ?? "", botId, on: true });
    const { id: threadId } = await world.api.threads.create({ title: "T", botIds: [botId] });
    const say = async (text: string) => {
      await world.api.messages.send({ threadId, text });
      return world.settled(threadId);
    };
    const cards = async () =>
      (await world.api.messages.list({ threadId })).messages
        .flatMap(({ actions }) => actions)
        .filter(({ status }) => status === "waiting");
    return { ...world, apps, botId, threadId, say, cards, shown, paint };
  }

  it("points in a window of the screen without a card, and logs it", async () => {
    const results: (ToolResult | undefined)[] = [];
    const region = [100, 90, 140, 110];
    const world = await setUp("screen", [
      async (use) => void (await use("screen_use_window", { program: "Paint", reason: "Show" })),
      async (use) => {
        results.push(await use("screen_point", { region, label: "Bold button" }));
        const outside = { region: [0, 0, 900, 10], label: "Nothing" };
        results.push(await use("screen_point", outside));
        world.paint.change();
        results.push(await use("screen_point", { region, label: "Bold button" }));
      },
    ]);
    await world.say("Where is Bold?");
    const [card] = await world.cards();
    // Only this window is allowed, not the steps in it.
    await world.api.approvals.approve({ id: card?.id ?? "" });
    await vi.waitFor(() => expect(results).toHaveLength(3));
    // 400 x 300 in the picture are 800 x 600 at 100, 50 on the screen.
    expect(world.shown).toMatchObject([{ box: [300, 230, 80, 40], label: "Bold button" }]);
    expect(results[1]?.text).toContain("inside the screenshot");
    expect(results[2]?.text).toContain("looks different");
    expect(world.paint.acts()).toEqual([]);
    expect(await world.cards()).toEqual([]);
    expect(await world.api.audit.list({})).toContainEqual(
      expect.objectContaining({ tool: "point", decision: "allowed", result: "done" }),
    );
    expect(world.engine.requests[0]?.system).toContain("<showing_where>");
  });

  it("points at a part of a program without a card, but only for the owner's own words", async () => {
    const results: (ToolResult | undefined)[] = [];
    const point = async (use: Use) => void results.push(await use("apps_point", save));
    const world = await setUp("apps", [point, point, point]);
    const { apps, botId, threadId, say, cards, shown } = world;
    // As after a card that the owner allowed.
    await apps.call("read", window, undefined, botId, false, threadId);
    await say("Where is Save?");
    expect(results[0]?.text).toContain("Nothing was clicked");
    expect(shown).toHaveLength(1);
    expect(await cards()).toEqual([]);

    world.chat.send(threadId, "Point", "schedule");
    await world.settled(threadId);
    expect(results[1]?.text).toContain("only when the owner asks");
    expect(shown).toHaveLength(1);

    await world.api.bots.setPermission({ id: botId, permission: "ask" });
    await say("And now?");
    expect(shown).toHaveLength(1);
    expect(await cards()).toMatchObject([{ tool: "point" }]);
  });
});

describe("the way to the desktop app", () => {
  afterEach(() => void vi.useRealTimers());
  const highlight = { botId: "a", box: [1, 2, 3, 4] as [number, number, number, number] };

  it("says who points, and whether it was shown", async () => {
    const sent: { id: number }[] = [];
    const guide = new Guide({ postMessage: (one) => void sent.push(one as never) }, () => "Kit");
    const first = guide.point({ ...highlight, label: "Save\n\u202ebutton" });
    expect(sent[0]).toMatchObject({
      type: "guide",
      from: "Kit",
      label: "Save button",
      seconds: 12,
    });
    expect(guide.heard("due")).toBe(false);
    expect(guide.heard({ type: "guided", id: sent[0]?.id, shown: true })).toBe(true);
    await first;
    const second = guide.point({ ...highlight, label: "Save" });
    guide.heard({ type: "guided", id: sent[1]?.id, shown: false });
    await expect(second).rejects.toThrow(/could not be shown/);
  });

  it("does not wait for ever", async () => {
    vi.useFakeTimers();
    const guide = new Guide({ postMessage: () => {} }, () => "Kit");
    const late = expect(guide.point({ ...highlight, label: "Save" })).rejects.toThrow(
      /not be shown/,
    );
    await vi.advanceTimersByTimeAsync(6_000);
    await late;
  });

  it("keeps a label to one line and leaves Hindi whole", () => {
    expect(plainLabel("  a\n\tb  ")).toBe("a b");
    expect(plainLabel("क्‍ष")).toBe("क्‍ष");
  });
});

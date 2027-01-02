import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Control, type StopReason, type Touch } from "../src/control.ts";
import { Events } from "../src/events.ts";
import { NotStartedError } from "../src/tool-source.ts";

const task = { threadId: "chat", botId: "kit", bot: "Kit" };

/** A made-up mouse and keyboard, and time that moves only when told to. */
function world() {
  const hands = new Set<{ touched: (what: Touch) => void; lost: () => void }>();
  let refuses = false;
  const control = new Control(new Events(), async (touched, lost) => {
    if (refuses) throw new Error("No hook.");
    const one = { touched, lost };
    hands.add(one);
    return () => void hands.delete(one);
  });
  const stops: [string, StopReason][] = [];
  control.onStop((threadId, reason) => stops.push([threadId, reason]));
  const touch = (what: Touch = "input") => {
    for (const { touched } of [...hands]) touched(what);
  };
  const lose = () => {
    for (const { lost } of [...hands]) lost();
  };
  const refuse = () => {
    refuses = true;
  };
  return { control, hands, touch, lose, refuse, stops, status: () => control.state()?.status };
}

/** An action that goes on until it is told how it ended, or is cut off. */
function long(before: "nothing" | "part" = "part") {
  const begun = vi.fn();
  let finish = () => {};
  const work = (signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      begun();
      finish = () => resolve("done");
      signal.addEventListener("abort", () =>
        reject(before === "nothing" ? new NotStartedError("Not yet.") : new Error("Cut off.")),
      );
    });
  return { work, begun, finish: () => finish() };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a bot that uses the mouse and keyboard", () => {
  it("starts only when the owner's hands have rested", async () => {
    const { control, touch, status } = world();
    const { work, begun, finish } = long();
    const run = control.act(task, work);
    await pass(500);
    touch();
    await pass(500);
    expect(status()).toBe("settling");
    expect(begun).not.toHaveBeenCalled();
    await pass(300);
    expect(status()).toBe("acting");
    expect(begun).toHaveBeenCalledOnce();
    finish();
    await expect(run).resolves.toBe("done");
  });

  it("is cut off at the first touch, in the same moment", async () => {
    const { control, touch, status } = world();
    let cut = false;
    const run = control.act(task, async (signal) => {
      signal.addEventListener("abort", () => {
        cut = true;
      });
      await new Promise(() => {});
    });
    run.catch(() => {});
    await pass(800);
    touch();
    expect(cut).toBe(true);
    expect(status()).toBe("paused");
  });

  it("goes on with the same step after Resume, if nothing of it had happened", async () => {
    const { control, touch, status } = world();
    const { work, begun, finish } = long("nothing");
    const run = control.act(task, work);
    await pass(800);
    touch();
    await pass(60_000);
    expect(begun).toHaveBeenCalledTimes(1);
    control.resume("chat");
    await pass(100);
    // The hand is still on the mouse that pressed Resume.
    touch();
    expect(status()).toBe("settling");
    await pass(800);
    expect(begun).toHaveBeenCalledTimes(2);
    finish();
    await expect(run).resolves.toBe("done");
  });

  it("never repeats a step that may have happened in part", async () => {
    const { control, touch } = world();
    const { work, begun } = long("part");
    const run = control.act(task, work);
    const failed = expect(run).rejects.toThrow(/took over in the middle/);
    await pass(800);
    touch();
    control.resume("chat");
    await pass(800);
    await failed;
    expect(begun).toHaveBeenCalledOnce();
  });

  it("holds back the next step while it is paused", async () => {
    const { control, touch } = world();
    await Promise.all([control.act(task, async () => "one"), pass(800)]);
    touch();
    const next = vi.fn(async () => "two");
    const run = control.act(task, next);
    await pass(10_000);
    expect(next).not.toHaveBeenCalled();
    control.resume("chat");
    await pass(800);
    await expect(run).resolves.toBe("two");
  });

  it("stops at two quick presses of Esc, and not at two slow ones", async () => {
    const { control, touch, stops, hands, status } = world();
    const { work } = long("nothing");
    const run = control.act(task, work);
    const failed = expect(run).rejects.toThrow(/owner stopped/);
    await pass(800);
    touch("escape");
    expect(status()).toBe("paused");
    await pass(360);
    touch("escape");
    expect(status()).toBe("paused");
    control.resume("chat");
    await pass(800);
    touch("escape");
    await pass(200);
    touch("escape");
    expect(stops).toEqual([["chat", "owner"]]);
    expect(status()).toBeUndefined();
    expect(hands.size).toBe(0);
    await failed;
  });

  it("stops from the app at any time, also while it waits", async () => {
    for (const ms of [0, 100, 800]) {
      const { control, stops, hands } = world();
      const run = control.act(task, long().work);
      const failed = expect(run).rejects.toThrow(/owner stopped/);
      await pass(ms);
      control.stop("another chat");
      expect(stops).toEqual([]);
      control.stop("chat");
      await failed;
      expect(stops).toEqual([["chat", "owner"]]);
      expect(hands.size).toBe(0);
    }
  });

  it("ends a task that stays paused", async () => {
    const { control, touch, stops } = world();
    const run = control.act(task, long().work);
    const failed = expect(run).rejects.toThrow(/did not say to go on/);
    await pass(800);
    touch();
    await pass(5 * 60_000 + 10);
    await failed;
    expect(stops).toEqual([["chat", "late"]]);
  });

  it("does nothing when nobody could notice the owner", async () => {
    const { control, refuse, stops } = world();
    refuse();
    const { work, begun } = long();
    await expect(control.act(task, work)).rejects.toThrow(/could no longer notice/);
    expect(begun).not.toHaveBeenCalled();
    expect(stops).toEqual([["chat", "lost"]]);

    const second = world();
    const run = second.control.act(task, long().work);
    const failed = expect(run).rejects.toThrow(/could no longer notice/);
    await pass(800);
    second.lose();
    await failed;
  });

  it("watches the mouse only while a bot acts", async () => {
    const { control, touch, hands } = world();
    expect(hands.size).toBe(0);
    await Promise.all([control.act(task, async () => "one"), pass(800)]);
    expect(hands.size).toBe(1);
    touch();
    await pass(500);
    expect(hands.size).toBe(0);
    control.resume("chat");
    await pass(800);
    expect(hands.size).toBe(1);
    control.end("chat");
    expect(hands.size).toBe(0);
    expect(control.state()).toBeNull();
  });

  it("serves one chat at a time, and one step at a time", async () => {
    const { control } = world();
    const order: string[] = [];
    const step = (name: string) =>
      control.act(task, async () => {
        order.push(`${name} begins`);
        await new Promise((resolve) => setTimeout(resolve, 100));
        order.push(`${name} ends`);
      });
    const both = Promise.all([step("one"), step("two")]);
    await pass(1200);
    await both;
    expect(order).toEqual(["one begins", "one ends", "two begins", "two ends"]);
    await expect(control.act({ ...task, threadId: "other" }, async () => "no")).rejects.toThrow(
      /another chat/,
    );
    control.end("chat");
    const other = control.act({ ...task, threadId: "other" }, async () => "yes");
    await pass(800);
    await expect(other).resolves.toBe("yes");
  });

  it("gives up waiting when its reply is stopped", async () => {
    const { control, touch } = world();
    const stop = new AbortController();
    await Promise.all([control.act(task, async () => "one"), pass(800)]);
    touch();
    const run = control.act(task, async () => "two", stop.signal);
    const failed = expect(run).rejects.toThrow("Stopped.");
    stop.abort(new Error("Stopped."));
    await failed;
  });
});

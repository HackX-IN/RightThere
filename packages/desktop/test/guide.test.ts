import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuideOverlay, guideMessage, guidePage, layOut } from "../src/guide.ts";

const main = { x: 0, y: 0, width: 1920, height: 1080 };
const inside = (one: Rectangle, other: Rectangle) =>
  one.x >= other.x &&
  one.y >= other.y &&
  one.x + one.width <= other.x + other.width &&
  one.y + one.height <= other.y + other.height;

describe("where the box and its label go", () => {
  it.each([
    ["in the middle", { x: 900, y: 500, width: 80, height: 30 }, main],
    ["in the top left corner", { x: 0, y: 0, width: 20, height: 20 }, main],
    ["at the bottom right", { x: 1880, y: 1060, width: 40, height: 20 }, main],
    ["as large as the monitor", main, main],
    [
      "on a monitor left of the main one",
      { x: -1500, y: -200, width: 60, height: 20 },
      { x: -1600, y: -300, width: 1600, height: 900 },
    ],
  ])("keeps both on the monitor: %s", (_where, box, screen) => {
    const layout = layOut(box, screen);
    if (!layout) throw new Error("Nothing to show.");
    const { window, frame, label } = layout;
    expect(inside(window, screen)).toBe(true);
    for (const one of [frame, label]) {
      expect(inside(one, { ...window, x: 0, y: 0 })).toBe(true);
    }
    const shown = { ...frame, x: frame.x + window.x, y: frame.y + window.y };
    expect(inside(box, shown)).toBe(true);
  });

  it("shows nothing for a place on no monitor", () => {
    expect(layOut({ x: 5000, y: 0, width: 10, height: 10 }, main)).toBeUndefined();
  });
});

it("writes what a bot says as text, in a page that runs nothing", () => {
  const layout = layOut({ x: 10, y: 10, width: 10, height: 10 }, main);
  if (!layout) throw new Error("Nothing to show.");
  const page = guidePage(layout, `<img src=x onerror="alert(1)">`, "</style><script>");
  expect(page).not.toMatch(/<img|<script/);
  expect(page).toContain("default-src 'none'");
});

describe("the overlay", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setUp(platform: NodeJS.Platform, options: { fails?: boolean } = {}) {
    const calls: [string, ...unknown[]][] = [];
    const created: BrowserWindowConstructorOptions[] = [];
    let open = 0;
    let onEsc: (() => void) | undefined;
    const overlay = new GuideOverlay({
      platform,
      create: (wanted) => {
        created.push(wanted);
        open++;
        let gone = false;
        const note =
          (name: string) =>
          (...given: unknown[]) =>
            void calls.push([name, ...given]);
        return {
          once: () => {},
          setIgnoreMouseEvents: note("ignoreMouse"),
          setAlwaysOnTop: note("onTop"),
          setVisibleOnAllWorkspaces: note("everywhere"),
          showInactive: note("show"),
          setBounds: note("bounds"),
          loadURL: async () => {
            if (options.fails) throw new Error("No page.");
          },
          isDestroyed: () => gone,
          destroy: () => {
            gone = true;
            open--;
          },
        } as unknown as BrowserWindow;
      },
      // A monitor at 150 %.
      toDip: (box) =>
        platform === "win32"
          ? {
              ...{ x: box.x / 1.5, y: box.y / 1.5 },
              ...{ width: box.width / 1.5, height: box.height / 1.5 },
            }
          : box,
      screenAt: () => main,
      onEscape: (pressed) => {
        onEsc = pressed;
        return () => {
          onEsc = undefined;
        };
      },
    });
    return { overlay, calls, created, open: () => open, onEsc: () => onEsc };
  }
  const request = guideMessage.parse({
    ...{ type: "guide", id: 1, box: [600, 300, 150, 60] },
    ...{ label: "Save button", from: "Kit", seconds: 12 },
  });

  it.each(["win32", "darwin"] as const)(
    "lets the mouse through and never the focus: %s",
    async (platform) => {
      const { overlay, calls, created } = setUp(platform);
      expect(await overlay.show(request)).toBe(true);
      const names = calls.map(([name]) => name);
      expect(calls).toContainEqual(["ignoreMouse", true]);
      expect(names.indexOf("ignoreMouse")).toBeLessThan(names.indexOf("show"));
      expect(created[0]).toMatchObject({
        ...{ show: false, focusable: false, alwaysOnTop: true },
        webPreferences: { sandbox: true, javascript: false },
      });
      expect(names.includes("everywhere")).toBe(platform === "darwin");
      // 600 pixels at 150 % are 400 on Windows. macOS already counts in points.
      const scale = platform === "win32" ? 1.5 : 1;
      expect(created[0]?.y).toBe(300 / scale - 6);
    },
  );

  it("goes after its time, and gives Esc back", async () => {
    const { overlay, open, onEsc } = setUp("win32");
    await overlay.show(request);
    vi.advanceTimersByTime(11_900);
    expect(open()).toBe(1);
    expect(onEsc()).toBeDefined();
    vi.advanceTimersByTime(200);
    expect(open()).toBe(0);
    expect(onEsc()).toBeUndefined();
  });

  it("goes when the owner presses Esc", async () => {
    const { overlay, open, onEsc } = setUp("darwin");
    await overlay.show(request);
    onEsc()?.();
    expect(open()).toBe(0);
    expect(onEsc()).toBeUndefined();
  });

  it("shows one at a time, also when two come at once", async () => {
    const { overlay, open } = setUp("win32");
    const both = await Promise.all([overlay.show(request), overlay.show(request)]);
    expect(both).toEqual([false, true]);
    expect(open()).toBe(1);
  });

  it("leaves nothing behind when it cannot be shown", async () => {
    const { overlay, open, onEsc } = setUp("win32", { fails: true });
    expect(await overlay.show(request)).toBe(false);
    expect(open()).toBe(0);
    expect(onEsc()).toBeUndefined();
  });

  it("takes no message with an impossible box", () => {
    const wrong = [
      [0, 0, 0, 10],
      [0, 0, -1, 1],
      [0, 0, 1e9, 1],
      [Number.NaN, 0, 1, 1],
    ];
    for (const box of wrong) {
      expect(guideMessage.safeParse({ ...request, box }).success, `${box}`).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  keysNeedCard,
  pressNeedsCard,
  readKeys,
  soundsRisky,
  toHelper,
  toRegion,
  toScreen,
} from "../src/screen-rules.ts";

const part = (names: string[], edits = false) => ({ kind: "Button", names, edits, secret: false });

describe("places", () => {
  it.each([
    ["100 percent", [0, 0, 1280, 720], [1280, 720], [640, 360], [640, 360]],
    ["125 percent, in real pixels", [125, 50, 1600, 900], [1280, 720], [640, 360], [925, 500]],
    ["150 percent, in real pixels", [0, 0, 1920, 1080], [1280, 720], [100, 100], [150, 150]],
    ["a second screen on the left", [-1920, 200, 960, 540], [960, 540], [10, 20], [-1910, 220]],
    ["a Retina screen, in points", [30, 40, 600, 400], [1200, 800], [600, 400], [330, 240]],
  ] as const)("finds the same place on %s", (_, bounds, size, at, expected) => {
    expect(toScreen([...at], [...size], [...bounds])).toEqual(expected);
  });

  it("stays inside the window for every pixel at the edge", () => {
    const bounds: [number, number, number, number] = [10, 20, 333, 217];
    for (const at of [
      [0, 0],
      [99, 49],
    ] as [number, number][]) {
      const [x, y] = toScreen(at, [100, 50], bounds);
      expect(x >= 10 && x < 343 && y >= 20 && y < 237).toBe(true);
    }
  });

  it.each([
    [-1, 0],
    [100, 0],
    [0, 50],
    [Number.NaN, 0],
  ])("refuses %d, %d outside the picture", (x, y) => {
    expect(() => toScreen([x, y], [100, 50], [0, 0, 200, 100])).toThrow(/outside the screenshot/);
  });

  it("zooms into the window's own pixels", () => {
    expect(toRegion([10, 10, 50, 30], [100, 50], [500, 500, 200, 100])).toEqual([20, 20, 80, 40]);
    expect(() => toRegion([50, 10, 10, 30], [100, 50], [0, 0, 200, 100])).toThrow(/region/);
  });
});

describe("what needs its own card", () => {
  it.each([
    "Send",
    "Reply all",
    "Delete file",
    "Buy now",
    "Pay $5",
    "Löschen",
    "Envoyer",
    "Eliminar",
    "Posts",
    "OK",
    "Yes",
  ])("%s", (name) => expect(soundsRisky(name)).toBe(true));
  it.each(["Bold", "Position", "Logo", "Italic", "Rectangle", "Next page", "Save", "Submenu"])(
    "not %s",
    (name) => expect(soundsRisky(name)).toBe(false),
  );

  it("asks for what has no name, for an unknown script, and when the bot itself says send", () => {
    expect(pressNeedsCard(part(["Bold"]), "the bold button")).toBe(false);
    expect(pressNeedsCard(part(["Bold"]), "the Send button")).toBe(true);
    expect(pressNeedsCard(part([""]), "the bold button")).toBe(true);
    expect(pressNeedsCard(part(["\ue724"]), "the pen")).toBe(true);
    expect(pressNeedsCard(part(["Отправить"]), "the bold button")).toBe(true);
    expect(pressNeedsCard(part(["Icon", "Send"]), "the icon")).toBe(true);
  });

  const box = part(["Text"], true);
  it.each(["Tab", "Page_Down", "ctrl+a", "ctrl+Home", "shift+Right", "BackSpace", "space"])(
    "not %s in a text box",
    (keys) => expect(keysNeedCard(readKeys(keys, "win32"), box)).toBe(false),
  );
  it.each(["Return", "ctrl+Enter", "ctrl+v", "ctrl+s", "alt+F4", "F5", "ctrl+w"])(
    "%s in a text box",
    (keys) => expect(keysNeedCard(readKeys(keys, "win32"), box)).toBe(true),
  );
  it("asks for a letter, Delete or Space where no text is written", () => {
    for (const keys of ["e", "Delete", "space"]) {
      expect(keysNeedCard(readKeys(keys, "win32"), part(["Send"]))).toBe(true);
    }
  });
});

describe("keys", () => {
  it.each(["super", "super+r", "win+l", "alt+Tab", "ctrl+Escape", "ctrl+alt+Delete", "ctrl+alt+t"])(
    "never presses %s on Windows",
    (keys) => expect(() => readKeys(keys, "win32")).toThrow(),
  );
  it.each([
    "cmd+space",
    "cmd+Tab",
    "cmd+alt+Escape",
    "ctrl+Up",
    "cmd+shift+4",
    "cmd+h",
    "cmd+shift+q",
  ])("never presses %s on a Mac", (keys) => expect(() => readKeys(keys, "darwin")).toThrow());
  it.each(["", "+", "ctrl+", "ctrl+ctrl+a", "hello", "constructor", "ctrl+$"])(
    "refuses %j",
    (keys) => expect(() => readKeys(keys, "win32")).toThrow(/not a key/),
  );
  it("tells each system its own numbers", () => {
    expect(toHelper(readKeys("ctrl+a", "win32"), "win32")).toEqual({ keys: [0x11, 0x41] });
    expect(toHelper(readKeys("Page_Down", "darwin"), "darwin")).toEqual({ keys: [121] });
    expect(toHelper(readKeys("cmd+a", "darwin"), "darwin")).toEqual({
      ...{ keys: [], character: "a", held: ["command"] },
    });
  });
});

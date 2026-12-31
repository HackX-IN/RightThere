import type { BrowserWindow, BrowserWindowConstructorOptions } from "electron";
import { expect, it } from "vitest";
import { changedChoices } from "../src/choices.ts";
import { TalkWindow, talkChange } from "../src/talk.ts";

function setUp(platform: NodeJS.Platform, taken: string[] = []) {
  const calls: string[] = [];
  const created: BrowserWindowConstructorOptions[] = [];
  const pressed = new Map<string, () => void>();
  const talk = new TalkWindow({
    platform,
    preload: "/app/preload.cjs",
    room: () => ({ x: 100, y: 0, width: 1000, height: 800 }),
    onKeys: (keys, press) => {
      if (taken.includes(keys)) return undefined;
      pressed.set(keys, press);
      return () => pressed.delete(keys);
    },
    create: (options) => {
      created.push(options);
      let isVisible = false;
      let isGone = false;
      let isFocused = false;
      const note =
        (name: string, act = () => {}) =>
        (...given: unknown[]) => {
          act();
          calls.push([name, ...given.map((one) => JSON.stringify(one))].join(" "));
        };
      const window = {
        isVisible: () => isVisible,
        isDestroyed: () => isGone,
        isFocused: () => isFocused,
        show: note("show", () => {
          isVisible = true;
        }),
        hide: note("hide", () => {
          isVisible = false;
        }),
        destroy: note("destroy", () => {
          isGone = true;
        }),
        focus: note("focus", () => {
          isFocused = true;
        }),
        blur: note("blur", () => {
          isFocused = false;
        }),
        setBounds: note("place"),
        setAlwaysOnTop: note("onTop"),
        setVisibleOnAllWorkspaces: note("everywhere"),
        once: () => {},
        loadURL: async (address: string) => note("load")(address),
        webContents: { setWebRTCIPHandlingPolicy: () => {}, on: () => {}, send: note("send") },
      };
      return window as unknown as BrowserWindow;
    },
  });
  const press = async (keys: string) => {
    pressed.get(keys)?.();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { talk, calls, created, pressed, press };
}

const KEYS = "Control+Shift+Space";
const HOME = "http://127.0.0.1:8786";
/** Windows gives the keyboard to the window below, so it must not stand among those on top. */
const HANDED_BACK = ["onTop false", "blur", 'onTop true "pop-up-menu"'];

it("has no window and no keys until the owner chooses some", () => {
  const { talk, created, pressed } = setUp("win32");
  talk.use("", HOME);
  expect([created.length, pressed.size, talk.isTaken]).toEqual([0, 0, false]);
});

it("is loaded before it is needed, and takes the keyboard when the keys go down", async () => {
  const { talk, calls, press } = setUp("win32");
  talk.use(KEYS, HOME);
  // "floating" would put it behind the taskbar on Windows, and then behind every other program.
  expect(calls).toEqual(['onTop true "pop-up-menu"', `load "${HOME}/?talk"`]);
  await press(KEYS);
  expect(calls.slice(2).map((call) => call.split(" ")[0])).toEqual([
    "place",
    "show",
    "focus",
    "send",
  ]);
  calls.length = 0;
  talk.change("back");
  talk.change(200);
  await press(KEYS);
  talk.change(0);
  expect(calls).toEqual([
    ...HANDED_BACK,
    'place {"x":380,"y":0,"width":440,"height":200}',
    "focus",
    'send "talk" "Control+Shift+Space"',
    ...HANDED_BACK,
    "hide",
  ]);
  calls.length = 0;
  await press(KEYS);
  talk.change("back");
  calls.length = 0;
  talk.change(0);
  expect(calls).toEqual(["hide"]);
});

it("follows the server and other keys, and lets go of both", async () => {
  const { talk, calls, created, pressed } = setUp("win32");
  talk.use(KEYS, HOME);
  talk.use(KEYS, HOME);
  expect(created).toHaveLength(1);
  talk.use("F9", "https://bots.example");
  expect([...pressed.keys()]).toEqual(["F9"]);
  expect(calls.slice(2)).toEqual([
    "destroy",
    'onTop true "pop-up-menu"',
    'load "https://bots.example/?talk"',
  ]);
  talk.use("", "https://bots.example");
  expect(pressed.size).toBe(0);
  expect(calls.at(-1)).toBe("destroy");
});

it("says when another program has the keys, and tries again later", () => {
  const taken = [KEYS];
  const { talk } = setUp("win32", taken);
  talk.use(KEYS, HOME);
  expect(talk.isTaken).toBe(true);
  taken.length = 0;
  talk.use(KEYS, HOME);
  expect(talk.isTaken).toBe(false);
});

it("is a panel on a Mac, so that the other program stays in front", () => {
  const mac = setUp("darwin");
  mac.talk.use(KEYS, HOME);
  expect(mac.created[0]).toMatchObject({ type: "panel" });
  expect(mac.calls[0]).toBe('onTop true "floating"');
  expect(mac.calls[1]).toContain("everywhere");
  mac.calls.length = 0;
  mac.talk.change("back");
  expect(mac.calls).toEqual(["blur"]);
  const windows = setUp("win32");
  windows.talk.use(KEYS, HOME);
  expect(windows.created[0]).not.toHaveProperty("type");
  for (const { created } of [mac, windows]) {
    expect(created[0]?.webPreferences).toMatchObject({ sandbox: true, nodeIntegration: false });
  }
});

it("takes only keys that nobody types with, and only what its page may ask", () => {
  const isFine = (talk: unknown) => changedChoices.safeParse({ talk }).success;
  for (const keys of ["", KEYS, "F9", "Shift+F9", "Alt+Super+D", "Control+1"]) {
    expect([keys, isFine(keys)]).toEqual([keys, true]);
  }
  for (const keys of ["D", "Shift+D", "Space", "Control", "Control+", "Escape", "F99", "x", 5]) {
    expect([keys, isFine(keys)]).toEqual([keys, false]);
  }
  expect(talkChange.safeParse(9_999).success).toBe(false);
  expect(talkChange.safeParse("front").success).toBe(false);
});

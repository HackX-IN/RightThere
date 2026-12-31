import { mac } from "../lib/keys.ts";

type Press = Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

/** The main key as Electron names it. Only keys that every keyboard has in the same place. */
function mainKey(code: string): string | undefined {
  const plain = /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1\d|2[0-4])))$/.exec(code);
  if (plain) return plain[1] ?? plain[2] ?? plain[3];
  return code === "Space" ? "Space" : undefined;
}

/** What was pressed, such as "Control+Shift+Space". Undefined when it would get in the way of typing. */
export function shortcutOf(press: Press): string | undefined {
  const main = mainKey(press.code);
  if (!main) return undefined;
  const held = [
    press.ctrlKey && "Control",
    press.altKey && "Alt",
    press.shiftKey && "Shift",
    press.metaKey && "Super",
  ].filter((name) => name !== false);
  const isSafe = press.ctrlKey || press.metaKey || press.altKey || /^F\d/.test(main);
  return isSafe ? [...held, main].join("+") : undefined;
}

const MAC_NAMES: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘" };
const NAMES: Record<string, string> = { Control: "Ctrl", Super: "Win" };

export const keysOf = (shortcut: string, onMac = mac) =>
  shortcut.split("+").map((key) => (onMac ? MAC_NAMES : NAMES)[key] ?? key);

const HELD: Record<string, string> = {
  Control: "Control",
  Alt: "Alt",
  Shift: "Shift",
  Super: "Meta",
};

/**
 * Whether letting go of this key lets go of the shortcut. Any of its keys counts: a Mac does not say
 * when a letter is let go while ⌘ is down.
 */
export function endsShortcut(shortcut: string, { key, code }: { key: string; code: string }) {
  return shortcut.split("+").some((name) => HELD[name] === key || name === mainKey(code));
}

/** Longer than any keyboard waits before it repeats a held key. */
const REPEAT_MS = 1_100;
/** A repeat may still be on its way when the keys go up. */
const LATE_MS = 250;

/**
 * Tells a press from the repeats of keys that stay down, which a system reports as presses too. After
 * the keys were seen going up, the next one is a press again.
 */
export class Presses {
  #isDown = false;
  #until = Number.NEGATIVE_INFINITY;

  isNew(now: number): boolean {
    const isRepeat = now < this.#until;
    if (!isRepeat) this.#isDown = true;
    if (this.#isDown) this.#until = now + REPEAT_MS;
    return !isRepeat;
  }

  released(now: number): void {
    this.#isDown = false;
    this.#until = now + LATE_MS;
  }
}

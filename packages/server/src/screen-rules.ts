import type { HandsAnswer } from "./hands.ts";
import { NotStartedError, RefusedError } from "./tool-source.ts";

export type Bounds = [number, number, number, number];
export type Size = [number, number];
type Part = NonNullable<HandsAnswer["part"]>;

/**
 * The middle of a pixel of the screenshot, as a place on the computer's screen. `bounds` counts in
 * what the system clicks in: pixels on Windows, points on macOS. So a scaled, a second and a Retina
 * screen need nothing of their own here.
 */
export function toScreen([x, y]: Size, size: Size, [left, top, width, height]: Bounds): Size {
  if (!(x >= 0 && y >= 0 && x < size[0] && y < size[1])) {
    throw new NotStartedError(
      `This place is outside the screenshot, which is ${size[0]}x${size[1]}. Nothing was clicked.`,
    );
  }
  const across = Math.floor(left + ((x + 0.5) * width) / size[0]);
  const down = Math.floor(top + ((y + 0.5) * height) / size[1]);
  return [Math.min(across, left + width - 1), Math.min(down, top + height - 1)];
}

/** A part of the screenshot, as a part of the window: from its corner, in the window's own pixels. */
export function toRegion(
  [x0, y0, x1, y1]: Bounds,
  size: Size,
  [, , width, height]: Bounds,
): Bounds {
  const inside = x0 >= 0 && y0 >= 0 && x1 <= size[0] && y1 <= size[1];
  if (!inside || x1 - x0 < 1 || y1 - y0 < 1) {
    throw new NotStartedError(
      `The region has to be [left, top, right, bottom] inside the screenshot of ${size[0]}x${size[1]}.`,
    );
  }
  const across = width / size[0];
  const down = height / size[1];
  return [
    Math.floor(x0 * across),
    Math.floor(y0 * down),
    Math.max(1, Math.round((x1 - x0) * across)),
    Math.max(1, Math.round((y1 - y0) * down)),
  ];
}

const WIDE = 48;
const HIGH = 32;
/** Differences below this are a blinking caret, a shadow or a video codec. */
const CLEARLY = 24;
const cell = (look: string, at: number) => Number.parseInt(look.slice(at * 2, at * 2 + 2), 16);
const differs = (a: string, b: string, at: number) => Math.abs(cell(a, at) - cell(b, at)) > CLEARLY;

/** Whether the window looks different around one place, given in parts of its width and height. */
export function changedAt(before: string, now: string, [x, y]: Size): boolean {
  const column = Math.min(WIDE - 1, Math.floor(x * WIDE));
  const row = Math.min(HIGH - 1, Math.floor(y * HIGH));
  for (let r = Math.max(0, row - 1); r <= Math.min(HIGH - 1, row + 1); r++) {
    for (let c = Math.max(0, column - 1); c <= Math.min(WIDE - 1, column + 1); c++) {
      if (differs(before, now, r * WIDE + c)) return true;
    }
  }
  return false;
}

/** Whether a good part of the window is different, as when a dialog opened. */
export function changedMuch(before: string, now: string): boolean {
  let count = 0;
  for (let at = 0; at < WIDE * HIGH; at++) if (differs(before, now, at)) count++;
  return count > (WIDE * HIGH) / 8;
}

/**
 * Words after which something is sent, deleted, bought, published or installed, in the languages that
 * most systems speak. Beginnings of words, because languages bend the ends. A word that is missing
 * here is why the names of an unknown script always ask, and why the owner sees every step.
 */
const RISKY = new RegExp(
  `^(${[
    "send|sent|reply|forward|delet|remov|eras|trash|recycle|discard|purge|wipe|clear|destroy|buy|purchas|pay|order|checkout|subscri|publish|post|share|upload|submit|confirm|approv|accept|agree|install|uninstall|transfer|donat|invit|call|dial|join|book|reserv|sign|log|authori|allow|grant|empty|reset|format|restore|replace|overwrite|merge|deploy|run|execute|unsubscri|block|report|don|ok|yes|continue|proceed|finish|apply|connect",
    "senden|sende|antwort|weiterleit|lösch|entfern|papierkorb|verwerf|kauf|bezahl|zahl|bestell|abonn|veröffentlich|teilen|hochlad|absend|abschick|bestätig|akzept|annehm|zustimm|installier|deinstallier|überweis|einlad|anruf|beitret|buch|reservier|anmeld|erlaub|zulass|leeren|zurücksetz|ersetz|überschreib|ausführ|ja|weiter|fortfahr|fertig|nicht",
    "envoy|répond|transf|supprim|effac|corbeille|abandon|achet|pay|command|abonn|publi|partag|télévers|soumet|confirm|accept|installer|désinstall|virement|invit|appel|rejoin|réserv|connex|autoris|vider|réinitial|remplac|écras|exécut|oui|continu|termin|ne",
    "envi|respond|reenvi|elimin|borr|quitar|papelera|descart|compr|pag|pedi|suscri|public|compart|sub|confirm|acept|instal|desinstal|transfer|invit|llam|unir|reserv|inici|permit|vaci|restablec|reemplaz|sobrescrib|ejecut|sí|si|continu|finaliz",
    "respost|encaminh|exclu|apag|remov|lixeira|descart|assin|partilh|carreg|aceit|convid|lig|entrar|esvazi|substitu|sim|não|conclu",
    "invia|rispond|inoltr|elimin|cancell|rimuov|cestin|scart|acquist|paga|ordin|abbon|pubblic|condivid|carica|conferm|accett|bonific|chiama|partecip|prenot|acced|consent|svuot|ripristin|sostitu|sovrascriv|esegui|sì|non",
    "verzend|verstuur|stuur|beantwoord|doorstur|verwijder|wis|prullenbak|kop|koop|betaal|bestel|plaats|deel|bevestig|accepteer|installeer|overmak|uitnodig|bel|deelnem|boek|toestaan|leeg|vervang|uitvoer|doorgaan|voltooi|niet",
    "wyślij|odpowiedz|przekaż|usuń|skasuj|kosz|odrzuć|kup|zapłać|zamów|subskrybuj|opublikuj|udostępnij|prześlij|potwierdź|zaakceptuj|zainstaluj|odinstaluj|przelej|zaproś|zadzwoń|dołącz|zezwól|opróżnij|zastąp|uruchom|tak|dalej|zakończ",
    "gönder|yanıtla|ilet|sil|kaldır|satın|öde|sipariş|yayınla|paylaş|yükle|onayla|kabul|kur|aktar|davet|ara|katıl|evet|devam|bitir",
  ].join("|")})`,
  "u",
);
/** Short beginnings that would also catch ordinary words. These have to be the whole word. */
const WHOLE = new Set(
  "log don ok yes ja ne si sí sim non sì tak ara sub pag bel kop wis run call sign kur sil lig book post pay ordin".split(
    " ",
  ),
);

/** Whether words name something that cannot simply be taken back. */
export function soundsRisky(text: string): boolean {
  return (
    text
      .normalize("NFC")
      .toLowerCase()
      .match(/[\p{L}\p{M}]+/gu) ?? []
  ).some((word) => {
    const [start] = RISKY.exec(word) ?? [];
    if (start === undefined) return false;
    // "posts" and "logs" still count, "position" and "logo" do not.
    return !WHOLE.has(start) || word.length <= start.length + (word.endsWith("s") ? 1 : 0);
  });
}

const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/u;
/** Icons have names in a private range of letters, which say nothing to anyone. */
const isNamed = (name: string) => /[\p{L}\p{N}]/u.test(name);

/** What the system calls the part, for the owner to read. It comes from the program, so it is short. */
export function labelOf({ kind, names, secret }: Part): string {
  if (secret) return "a password box";
  const own = names.find(isNamed)?.replace(/\s+/g, " ").trim().slice(0, 80);
  return own ? `"${own}" (${kind || "part"})` : `${kind || "a part"} without a name`;
}

/**
 * Whether a press on this part needs its own card. Only what the system itself names counts as safe:
 * what the bot says about it can make things stricter and never looser.
 */
export function pressNeedsCard(part: Part, said = ""): boolean {
  if (part.edits) return false;
  const [own = ""] = part.names;
  if (!isNamed(own)) return true;
  return namesNeedCard([...part.names, said]);
}

/** Also true for a script that no list here knows. */
export const namesNeedCard = (names: string[]): boolean =>
  names.some((name) => soundsRisky(name) || OTHER_SCRIPT.test(name));

export function refuseSecret(part: Part): void {
  if (part.secret) {
    throw new RefusedError("This is a password box. Only the owner types there: tell them.");
  }
}

interface Key {
  windows: number;
  mac: number;
}
/** By the names that models use for them, in small letters. */
const KEYS: Record<string, Key> = {
  enter: { windows: 0x0d, mac: 36 },
  tab: { windows: 0x09, mac: 48 },
  escape: { windows: 0x1b, mac: 53 },
  space: { windows: 0x20, mac: 49 },
  backspace: { windows: 0x08, mac: 51 },
  delete: { windows: 0x2e, mac: 117 },
  up: { windows: 0x26, mac: 126 },
  down: { windows: 0x28, mac: 125 },
  left: { windows: 0x25, mac: 123 },
  right: { windows: 0x27, mac: 124 },
  home: { windows: 0x24, mac: 115 },
  end: { windows: 0x23, mac: 119 },
  pageup: { windows: 0x21, mac: 116 },
  pagedown: { windows: 0x22, mac: 121 },
};
const FUNCTION_KEYS = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111];
for (const [at, mac] of FUNCTION_KEYS.entries()) KEYS[`f${at + 1}`] = { windows: 0x70 + at, mac };
const SAME: Record<string, string> = {
  ...{ return: "enter", kp_enter: "enter", esc: "escape", del: "delete", spacebar: "space" },
  ...{ page_up: "pageup", page_down: "pagedown", prior: "pageup", next: "pagedown" },
  ...{ arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right" },
};
const HELD: Record<string, "ctrl" | "shift" | "alt" | "command"> = {
  ...{ ctrl: "ctrl", control: "ctrl", control_l: "ctrl", shift: "shift", shift_l: "shift" },
  ...{ alt: "alt", alt_l: "alt", option: "alt", opt: "alt" },
  ...{ cmd: "command", command: "command", super: "command", super_l: "command" },
  ...{ win: "command", windows: "command", meta: "command" },
};
const HELD_KEYS = {
  ctrl: { windows: 0x11, mac: 59, name: "control" },
  shift: { windows: 0x10, mac: 56, name: "shift" },
  alt: { windows: 0x12, mac: 58, name: "option" },
  command: { windows: 0x5b, mac: 55, name: "command" },
};

export interface Combination {
  held: (keyof typeof HELD_KEYS)[];
  /** The name in our own list, or one letter or digit. */
  key: string;
}

/** Reads "ctrl+s" or "Page_Down". Throws for what no bot may press. */
export function readKeys(text: string, platform: NodeJS.Platform): Combination {
  const names = text.trim().toLowerCase().split("+");
  const last = names.pop() ?? "";
  const key = SAME[last] ?? last;
  const held = names.map((name) => HELD[name]);
  if (!held.every((one) => one !== undefined) || new Set(held).size !== held.length) {
    throw new NotStartedError(`"${text}" is not a key that can be pressed.`);
  }
  if (!Object.hasOwn(KEYS, key) && !/^[a-z0-9]$/.test(key)) {
    throw new NotStartedError(
      `"${text}" is not a key that can be pressed. Use names such as ctrl+a, Tab or Page_Down, and type for text.`,
    );
  }
  if (leavesWindow(held, key, platform)) {
    throw new RefusedError(
      "This combination reaches beyond the window that the owner allowed, so it is never pressed.",
    );
  }
  return { held, key };
}

function leavesWindow(held: Combination["held"], key: string, platform: NodeJS.Platform): boolean {
  const has = (name: Combination["held"][number]) => held.includes(name);
  if (platform === "darwin") {
    // Spotlight, the app switcher, Mission Control, Force Quit, the Dock and pictures of the screen.
    if (has("command") && (["tab", "space"].includes(key) || has("alt") || has("ctrl")))
      return true;
    if (has("command") && (key === "h" || key === "m" || (has("shift") && /^[0-9q]$/.test(key)))) {
      return true;
    }
    return has("ctrl") && !/^[a-z]$/.test(key);
  }
  if (has("command")) return true;
  if (has("alt") && (["tab", "escape", "space"].includes(key) || has("ctrl"))) return true;
  return has("ctrl") && key === "escape";
}

const MOVES = new Set("tab escape up down left right home end pageup pagedown".split(" "));

/** Whether this combination needs its own card. Enter often sends, and other shortcuts can do anything. */
export function keysNeedCard({ held, key }: Combination, focused: Part): boolean {
  const others = held.filter((one) => one !== "shift");
  if (MOVES.has(key) && others.every((one) => one === "ctrl")) return false;
  if (key === "space" && held.length === 0) return pressNeedsCard(focused);
  if (!focused.edits) return true;
  if (others.length === 0) return !(/^[a-z0-9]$/.test(key) || /^(backspace|delete)$/.test(key));
  const [main] = others;
  // Not v: nobody knows what lies on the clipboard, and the picture that follows would show it.
  return !(
    others.length === 1 &&
    (main === "ctrl" || main === "command") &&
    /^([acxzyb]|backspace)$/.test(key)
  );
}

/** What the helper of each system is told. */
export function toHelper({ held, key }: Combination, platform: NodeJS.Platform) {
  const known = Object.hasOwn(KEYS, key) ? KEYS[key] : undefined;
  if (platform === "darwin") {
    return known
      ? { keys: [...held.map((name) => HELD_KEYS[name].mac), known.mac] }
      : { keys: [], character: key, held: held.map((name) => HELD_KEYS[name].name) };
  }
  // Letters and digits have their own capital as a number, whatever the keyboard.
  const code = known?.windows ?? key.toUpperCase().charCodeAt(0);
  return { keys: [...held.map((name) => HELD_KEYS[name].windows), code] };
}

/** Keys held during a click, such as "shift" or "ctrl+shift". */
export function readHeld(text: string | undefined, platform: NodeJS.Platform): number[] {
  if (!text) return [];
  const held = text.toLowerCase().split("+");
  return held.map((name) => {
    const one = HELD[name.trim()];
    if (!one || (one === "command" && platform !== "darwin")) {
      throw new NotStartedError("Only shift, ctrl, alt and, on a Mac, cmd can be held in a click.");
    }
    return HELD_KEYS[one][platform === "darwin" ? "mac" : "windows"];
  });
}

const HIDDEN =
  "\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Co}\\p{Cs}\\u034f\\u115f\\u1160\\u17b4\\u17b5\\u180b-\\u180f\\u2800\\u3164\\ufe00-\\ufe0f\\uffa0\\u{e0100}-\\u{e01ef}";
const EMOJI = "\\p{Extended_Pictographic}\\ufe0f?\\p{Emoji_Modifier}?";
/** These scripts are written with joiners, which are invisible in every other one. */
const JOINING =
  "Arabic Devanagari Bengali Gurmukhi Gujarati Oriya Tamil Telugu Kannada Malayalam Sinhala"
    .split(" ")
    .map((name) => `\\p{Script=${name}}`)
    .join("");
const SEARCH = new RegExp(
  `(${EMOJI}(?:\\u200d${EMOJI})*|(?<=[${JOINING}])[\\u200c\\u200d](?=[${JOINING}])|[\\n\\t])|[${HIDDEN}]`,
  "gu",
);

/**
 * Text for a decision of the owner. Signs that nobody can see, or that turn the order of the others
 * around, are named, and empty space that would push the rest out of sight is counted.
 */
export function visibleText(text: string): string {
  return text
    .replaceAll("\r\n", "\n")
    .replace(SEARCH, (sign, fine?: string) => {
      const code = sign.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0");
      return fine ? sign : `[U+${code}]`;
    })
    .replace(/\n(?:[^\S\n]*\n){4,}/g, (gap) => `\n[${gap.split("\n").length - 2} empty lines]\n`)
    .replace(/[^\S\n]{40,}/g, (gap) => ` [${gap.length} spaces] `);
}

/** The same for every text and name inside the arguments of an action. */
export function visible<T>(value: T): T {
  if (typeof value === "string") return visibleText(value) as T;
  if (Array.isArray(value)) return value.map(visible) as T;
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [visibleText(name), visible(inner)]),
  ) as T;
}

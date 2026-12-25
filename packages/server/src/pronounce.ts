import { soundOut } from "./sound-out.ts";

/**
 * The local voice knows only the words in its pronunciation list and silently leaves out all
 * others. So numbers become words here, and other words get guessed sounds or are spelled.
 */
const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = ["", "", ..."twenty thirty forty fifty sixty seventy eighty ninety".split(" ")];
const SCALES: [number, string][] = [
  [1_000_000_000, "billion"],
  [1_000_000, "million"],
  [1000, "thousand"],
];

function whole(value: number): string {
  for (const [size, name] of SCALES) {
    if (value < size) continue;
    const rest = value % size;
    return `${whole(Math.floor(value / size))} ${name}${rest ? ` ${whole(rest)}` : ""}`;
  }
  if (value >= 100) {
    // "and" is how it is said, and it keeps "four hundred and fifty" from blurring into "150".
    const rest = value % 100;
    return `${whole(Math.floor(value / 100))} hundred${rest ? ` and ${whole(rest)}` : ""}`;
  }
  if (value < 20) return ONES[value] as string;
  return `${TENS[Math.floor(value / 10)]}${value % 10 ? ` ${ONES[value % 10]}` : ""}`;
}

const digits = (text: string) => [...text].map((digit) => ONES[Number(digit)]).join(" ");

function number(text: string): string {
  const [head = "", tail] = text.replaceAll(",", "").split(".");
  // Phone numbers, codes and very large values are read digit by digit.
  const spoken = head.length > 12 || /^0\d/.test(head) ? digits(head) : whole(Number(head));
  return tail === undefined ? spoken : `${spoken} point ${digits(tail)}`;
}

const SIGNS: Record<string, string> = { $: "dollars", "€": "euros", "£": "pounds", "₹": "rupees" };
const SCALE_WORDS: Record<string, string> = {
  k: "thousand",
  K: "thousand",
  M: "million",
  B: "billion",
};
const UNITS: Record<string, string> = {
  ms: "milliseconds",
  KB: "kilobytes",
  MB: "megabytes",
  GB: "gigabytes",
  TB: "terabytes",
  km: "kilometres",
  kg: "kilograms",
  am: "a m",
  pm: "p m",
  x: "times",
  k: "thousand",
};
const SHORT: [RegExp, string][] = [
  [/\be\.g\./gi, "for example"],
  [/\bi\.e\./gi, "that is"],
  [/\betc\./gi, "and so on."],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bjson\b/gi, "jason"],
];
const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );
const NTH: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};

/** 1 is "first" and 25 is "twenty fifth". */
function ordinal(value: number): string {
  const parts = whole(value).split(" ");
  const last = parts.pop() as string;
  parts.push(NTH[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`));
  return parts.join(" ");
}

/** Day first, as most of the world writes it, unless only the other order can be a date. */
function date(found: string, first: string, second: string, year: string): string {
  const [day, month] = Number(second) > 12 ? [second, first] : [first, second];
  const name = MONTHS[Number(month) - 1];
  return name && Number(day) <= 31 ? `${Number(day)} ${name} ${year}` : found;
}

/** Turns the ways in which work is written down into the ways in which it is said. */
function written(text: string): string {
  let said = text;
  for (const [short, long] of SHORT) said = said.replace(short, long);
  return (
    said
      .replace(
        /([$€£₹])\s?(\d(?:[\d,]*\d)?(?:\.\d+)?)(?:\s?([kKMB])\b)?/g,
        (_, sign, value, scale) =>
          `${value} ${scale ? `${SCALE_WORDS[scale]} ` : ""}${SIGNS[sign]}`,
      )
      .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, date)
      .replace(/\bv(?=\d+\.\d)/g, "version ")
      // Versions and addresses of machines: "2.3.1" is not a decimal number.
      .replace(/\d+(?:\.\d+){2,}/g, (found) => found.replaceAll(".", " point "))
      .replace(/(\d{1,2}):(\d{2})(?!\d)/g, (_, hour, minute) => {
        const rest = minute === "00" ? "o'clock" : minute[0] === "0" ? `oh ${minute[1]}` : minute;
        return `${hour} ${rest}`;
      })
      .replace(/\b(\d{1,3})(?:st|nd|rd|th)\b/g, (_, value) => ordinal(Number(value)))
      .replace(/(?<![\d-])(\d{1,3})\s?[-–]\s?(\d{1,3})(?![\d-])/g, "$1 to $2")
      .replace(
        /(\d)(ms|KB|MB|GB|TB|km|kg|am|pm|x|k)\b/g,
        (_, digit, unit) => `${digit} ${UNITS[unit]}`,
      )
      .replace(/#(?=\d)/g, "number ")
      .replace(/@/g, " at ")
      .replace(/(?<=[\p{L}\d])\.(?=\p{Ll})/gu, " dot ")
      .replace(/(?<![\p{L}\d])\/(?=\p{L})|(?<=\p{L})\/(?=\p{L})/gu, " slash ")
      // "getUserById" is four words.
      .replace(/(?<=\p{Ll})(?=\p{Lu}\p{Ll})|(?<=\p{Ll}{2})(?=\p{Lu})/gu, " ")
      .replace(/%/g, " percent")
      .replace(/&/g, " and ")
  );
}

/**
 * `learn` takes a word whose sounds were guessed from its letters, so that the voice can be told
 * them. Without it, and for abbreviations, an unknown word is spelled.
 */
export function pronounce(
  text: string,
  knows: (word: string) => boolean,
  learn?: (word: string, sounds: string) => void,
): string {
  return written(text)
    .replace(/\d[\d,]*\d(?:\.\d+)?|\d(?:\.\d+)?/g, (found) => ` ${number(found)} `)
    .replace(/[\p{L}][\p{L}\p{M}']*/gu, (word) => {
      if (knows(word.toLowerCase())) return word;
      // Accents are dropped first: "José" is known or spelled as "Jose".
      const plain = word.normalize("NFD").replace(/\p{M}/gu, "");
      if (knows(plain.toLowerCase())) return plain;
      const sounds = learn && plain !== plain.toUpperCase() ? soundOut(plain) : undefined;
      if (sounds) {
        learn?.(plain.toLowerCase(), sounds);
        return plain;
      }
      return [...plain].filter((letter) => /[a-z]/i.test(letter)).join(" ");
    })
    .replace(/\s+/g, " ")
    .replace(/ (?=[.,!?;:](\s|$))/g, "")
    .trim();
}

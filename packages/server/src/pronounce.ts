/**
 * The local voice knows only the words in its pronunciation list and silently leaves out all
 * others. So numbers become words here, and an unknown word is spelled letter by letter.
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
    const rest = value % 100;
    return `${whole(Math.floor(value / 100))} hundred${rest ? ` ${whole(rest)}` : ""}`;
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

export function pronounce(text: string, knows: (word: string) => boolean): string {
  return text
    .replace(
      /([$€£₹])\s?(\d(?:[\d,]*\d)?(?:\.\d+)?)/g,
      (_, sign, value) => `${value} ${SIGNS[sign]}`,
    )
    .replace(/(\d{1,2}):(\d{2})(?!\d)/g, (_, hour, minute) => {
      const rest = minute === "00" ? "o'clock" : minute[0] === "0" ? `oh ${minute[1]}` : minute;
      return `${hour} ${rest}`;
    })
    .replace(/%/g, " percent")
    .replace(/&/g, " and ")
    .replace(/\d[\d,]*\d(?:\.\d+)?|\d(?:\.\d+)?/g, (found) => ` ${number(found)} `)
    .replace(/[\p{L}][\p{L}\p{M}']*/gu, (word) => {
      if (knows(word.toLowerCase())) return word;
      // Accents are dropped first: "José" is known or spelled as "Jose".
      const plain = word.normalize("NFD").replace(/\p{M}/gu, "");
      if (knows(plain.toLowerCase())) return plain;
      return [...plain].filter((letter) => /[a-z]/i.test(letter)).join(" ");
    })
    .replace(/\s+/g, " ")
    .trim();
}

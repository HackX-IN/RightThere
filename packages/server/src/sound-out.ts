/**
 * Guesses how a name sounds from its letters, in the voice's own sound signs. Names from languages
 * that are written as they are spoken come out well; the rest still beat a list of letters.
 */
const GROUPS: [string, string][] = [
  ["tch", "tʃ"],
  ["sh", "ʃ"],
  ["ch", "tʃ"],
  ["ph", "f"],
  ["th", "t"],
  ["kh", "k"],
  ["gh", "ɡ"],
  ["bh", "b"],
  ["dh", "d"],
  ["ck", "k"],
  ["qu", "kw"],
  ["ee", "iː"],
  ["ea", "iː"],
  ["ie", "iː"],
  ["oo", "uː"],
  ["ai", "eɪ"],
  ["ay", "eɪ"],
  ["ei", "eɪ"],
  ["au", "ɔː"],
  ["aw", "ɔː"],
  ["ou", "aʊ"],
  ["oa", "oʊ"],
];
const SINGLE: Record<string, string> = {
  a: "ɑː",
  b: "b",
  d: "d",
  e: "ɛ",
  f: "f",
  g: "ɡ",
  h: "h",
  i: "ɪ",
  j: "dʒ",
  k: "k",
  l: "l",
  m: "m",
  n: "n",
  o: "oʊ",
  p: "p",
  q: "k",
  r: "ɹ",
  s: "s",
  t: "t",
  u: "ʊ",
  v: "v",
  w: "w",
  x: "ks",
  z: "z",
};
const VOWEL = /[aeiouy]/;

/** Undefined when the word has no vowel to say, such as an abbreviation. */
export function soundOut(word: string): string | undefined {
  const letters = word.toLowerCase();
  if (!/^[a-z]{3,}$/.test(letters) || !VOWEL.test(letters)) return undefined;
  let sounds = "";
  let stressed = false;
  for (let at = 0; at < letters.length; ) {
    const letter = letters[at] as string;
    const group = GROUPS.find(([written]) => letters.startsWith(written, at));
    const next = letters[at + 1] ?? "";
    let sound: string;
    if (group) sound = group[1];
    else if (letter === next && !VOWEL.test(letter)) sound = "";
    else if (letter === "y") sound = VOWEL.test(next) ? "j" : "i";
    else if (letter === "c") sound = /[eiy]/.test(next) ? "s" : "k";
    // A last "a" or "i" is short in "Priya" and clear in "Ravi".
    else if (letter === "a" && at === letters.length - 1) sound = "ə";
    else if (letter === "i" && at === letters.length - 1) sound = "i";
    // "Priya", "Maria": an "i" before another vowel sound is long.
    else if (letter === "i" && /[aoy]/.test(next)) sound = "iː";
    // "Factro": an "a" shut in by two consonants is flat, except before "r".
    else if (letter === "a" && /^a[b-df-hj-np-qs-tv-xz]{2}/.test(letters.slice(at))) sound = "æ";
    else sound = SINGLE[letter] ?? "";
    if (!stressed && /[ɑæɛɪoʊəiueaɔ]/.test(sound)) {
      sounds += "ˈ";
      stressed = true;
    }
    sounds += sound;
    at += group ? group[0].length : 1;
  }
  return sounds;
}

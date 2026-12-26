export type TokenKind =
  "plain" | "comment" | "string" | "number" | "keyword" | "title" | "type" | "attr";
export interface Token {
  kind: TokenKind;
  text: string;
}

interface Grammar {
  name: string;
  /** Named groups give the kind. `word` is looked up in the keywords. */
  pattern?: RegExp;
  keywords?: Set<string>;
  /** Keywords count in capitals too. */
  anyCase?: boolean;
}

const words = (text: string) => new Set(text.split(" "));

const SLASHES = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;
const HASH = String.raw`(?<![^\s;(])#[^\n]*`;
const DOUBLE = String.raw`"(?:\\[\s\S]|[^"\\\n])*"?`;
const SINGLE = String.raw`'(?:\\[\s\S]|[^'\\\n])*'?`;
const BACKTICK = "`(?:\\\\[\\s\\S]|[^`\\\\])*`?";
const NUMBER = String.raw`(?<![\w$])(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\w{0,3}`;
const WORD = String.raw`[A-Za-z_$][\w$]*`;

/** Every alternative reads each letter once, so no text can make it slow. */
function code(comment: string, strings: string[], extra = ""): RegExp {
  return new RegExp(
    `(?<comment>${comment})|(?<string>${strings.join("|")})|${extra}(?<number>${NUMBER})|(?<word>${WORD})`,
    "g",
  );
}

const cLike = code(SLASHES, [DOUBLE, SINGLE]);
const at = String.raw`(?<attr>@[\w.]+)|`;

const JS = words(
  "abstract any as async await boolean break case catch class const continue debugger default delete do else enum export extends false finally for from function get if implements import in instanceof interface keyof let namespace never new null number of private protected public readonly return satisfies set static string super switch this throw true try type typeof undefined unknown var void while yield",
);
const js = code(SLASHES, [DOUBLE, SINGLE, BACKTICK]);
const markup =
  /(?<comment><!--[\s\S]*?(?:-->|$))|(?<keyword><[!/?]?[\w:.-]+|\/?>)|(?<string>(?<==)(?:"[^"]*"?|'[^']*'?))|(?<attr>(?<=\s)[\w:@.-]+(?==))/g;

const GRAMMARS: Record<string, Grammar> = {
  js: { name: "JavaScript", pattern: js, keywords: JS },
  ts: { name: "TypeScript", pattern: js, keywords: JS },
  json: {
    name: "JSON",
    pattern: new RegExp(
      `(?<comment>${SLASHES})|(?<attr>"(?:\\\\.|[^"\\\\\\n])*"(?=\\s{0,9}:))|(?<string>${DOUBLE})|(?<number>-?${NUMBER})|(?<word>${WORD})`,
      "g",
    ),
    keywords: words("true false null"),
  },
  python: {
    name: "Python",
    pattern: code(
      "#[^\\n]*",
      [`"""[\\s\\S]*?(?:"""|$)`, `'''[\\s\\S]*?(?:'''|$)`, DOUBLE, SINGLE],
      at,
    ),
    keywords: words(
      "False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield",
    ),
  },
  shell: {
    name: "Shell",
    pattern: code(
      HASH,
      [`"(?:\\\\[\\s\\S]|[^"\\\\])*"?`, `'[^']*'?`],
      String.raw`(?<attr>\$\{[^}\n]*\}?|\$[\w?#@*]+|(?<=\s)--?[A-Za-z][\w-]*)|`,
    ),
    keywords: words(
      "case cd do done echo elif else esac exit export fi for function if in local return set source sudo then until while",
    ),
  },
  powershell: {
    name: "PowerShell",
    pattern: code(
      `<#[\\s\\S]*?(?:#>|$)|${HASH}`,
      ['"(?:`[\\s\\S]|[^"`])*"?', `'[^']*'?`],
      String.raw`(?<attr>\$[\w:]+|(?<=\s)-[A-Za-z]\w*)|(?<title>[A-Z][a-z]+-[A-Z]\w+)|`,
    ),
    keywords: words(
      "begin break catch class continue do else elseif end exit finally for foreach function if in param process return switch throw try until while",
    ),
    anyCase: true,
  },
  html: { name: "HTML", pattern: markup },
  xml: { name: "XML", pattern: markup },
  css: {
    name: "CSS",
    pattern: new RegExp(
      `(?<comment>${SLASHES})|(?<string>${DOUBLE}|${SINGLE})|(?<keyword>@[\\w-]+|![a-z]+)|(?<attr>(?<![\\w.#&:-])[\\w-]+(?=\\s{0,9}:\\s))|(?<number>#[\\da-fA-F]{3,8}\\b|(?<![\\w-])-?\\d+(?:\\.\\d+)?[a-z%]*)|(?<title>(?<![\\w-])[\\w-]+(?=\\())`,
      "g",
    ),
  },
  sql: {
    name: "SQL",
    pattern: code(String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, [`'(?:''|[^'])*'?`, DOUBLE]),
    keywords: words(
      "add all alter and any as asc between by case check column constraint create cross default delete desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer over partition primary references returning right select set table then true union unique update using values view when where with",
    ),
    anyCase: true,
  },
  yaml: {
    name: "YAML",
    pattern: new RegExp(
      `(?<comment>${HASH})|(?<attr>(?<=^[ \\t-]{0,60})[\\w./-]+(?=:(?:\\s|$)))|(?<string>${DOUBLE}|(?<!\\w)${SINGLE})|(?<number>${NUMBER}(?![\\w.:-]))|(?<word>${WORD})`,
      "gm",
    ),
    keywords: words("true false null yes no on off"),
  },
  toml: {
    name: "TOML",
    pattern: new RegExp(
      `(?<comment>(?:${HASH})|^;[^\\n]*)|(?<title>^\\[[^\\n]*\\])|(?<attr>^[\\w.-]+(?=\\s{0,9}=))|(?<string>${DOUBLE}|${SINGLE})|(?<number>${NUMBER})|(?<word>${WORD})`,
      "gm",
    ),
    keywords: words("true false"),
  },
  java: {
    name: "Java",
    pattern: code(SLASHES, [DOUBLE, SINGLE], at),
    keywords: words(
      "abstract boolean break byte case catch char class continue default do double else enum extends false final finally float for if implements import instanceof int interface long new null package private protected public record return short static super switch this throw throws true try var void while",
    ),
  },
  kotlin: {
    name: "Kotlin",
    pattern: code(SLASHES, [DOUBLE, SINGLE], at),
    keywords: words(
      "as break by class companion continue data do else false for fun if import in interface internal is it lateinit null object open override package private return sealed super suspend this throw true try val var when while",
    ),
  },
  csharp: {
    name: "C#",
    pattern: cLike,
    keywords: words(
      "abstract as async await base bool break case catch char class const continue decimal default do double else enum false finally float for foreach get if in int interface internal is long namespace new null object out override private protected public readonly record ref return sealed set static string struct switch this throw true try using var virtual void while yield",
    ),
  },
  c: {
    name: "C",
    pattern: code(SLASHES, [DOUBLE, SINGLE], `(?<attr>#[a-z]+)|`),
    keywords: words(
      "auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false float for friend if inline int long namespace new noexcept nullptr operator private protected public return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while",
    ),
  },
  go: {
    name: "Go",
    pattern: code(SLASHES, [DOUBLE, SINGLE, "`[^`]*`?"]),
    keywords: words(
      "any bool break byte case chan const continue default defer else error fallthrough false float64 for func go goto if import int int64 interface map nil package range return select string struct switch true type uint var",
    ),
  },
  rust: {
    name: "Rust",
    pattern: code(
      SLASHES,
      [`"(?:\\\\[\\s\\S]|[^"\\\\])*"?`, String.raw`'(?:\\.|[^'\\\n])'`],
      String.raw`(?<attr>#!?\[[^\]\n]*\]?|'[a-z_]+)|(?<title>[a-z_]+!)|`,
    ),
    keywords: words(
      "as async await bool break const continue crate dyn else enum extern false fn for i32 i64 if impl in let loop match mod move mut pub ref return self Self static str struct super trait true type u8 u32 u64 unsafe use usize where while",
    ),
  },
  php: {
    name: "PHP",
    pattern: code(
      `${SLASHES}|#(?!\\[)[^\\n]*`,
      [DOUBLE, SINGLE],
      String.raw`(?<attr>\$\w+|<\?php|\?>)|`,
    ),
    keywords: words(
      "abstract array as break case catch class const continue default do echo else elseif extends false final finally fn for foreach function if implements interface match namespace new null private protected public readonly return static string switch this throw true try use void while",
    ),
  },
  ruby: {
    name: "Ruby",
    pattern: code(HASH, [DOUBLE, SINGLE], String.raw`(?<attr>(?<![\w:]):\w+|@{1,2}\w+)|`),
    keywords: words(
      "and begin break case class def do else elsif end ensure false for if in module next nil not or puts require rescue return self super then true unless until when while yield",
    ),
  },
  swift: {
    name: "Swift",
    pattern: code(SLASHES, [DOUBLE], at),
    keywords: words(
      "as async await break case catch class continue default defer do else enum extension false for func guard if import in init inout internal is let nil override private protocol public return self static struct super switch throw throws true try var weak where while",
    ),
  },
  diff: { name: "Changes" },
  markdown: { name: "Markdown" },
  csv: { name: "CSV" },
  text: { name: "Text" },
};

const ALIASES: Record<string, string> = {
  js: "javascript jsx mjs cjs node",
  ts: "typescript tsx mts cts",
  json: "json5 jsonc jsonl",
  python: "py python3",
  shell: "bash sh zsh console shellscript shell-session",
  powershell: "ps1 pwsh ps",
  html: "htm vue svelte",
  xml: "svg xhtml plist",
  css: "scss less",
  sql: "postgres postgresql mysql sqlite",
  yaml: "yml",
  toml: "ini conf properties",
  kotlin: "kt",
  csharp: "cs c#",
  c: "h cpp c++ cc hpp",
  go: "golang",
  rust: "rs",
  ruby: "rb",
  diff: "patch",
  markdown: "md",
  text: "txt plain plaintext log",
};
const aliases = new Map(
  Object.entries(ALIASES).flatMap(([id, names]) =>
    names.split(" ").map((name) => [name, id] as const),
  ),
);

/** A bot can write anything after the fence, also words such as `constructor`. */
function find(language: string): [string, Grammar] | undefined {
  const name = language.toLowerCase();
  const id = aliases.get(name) ?? name;
  const grammar = Object.hasOwn(GRAMMARS, id) ? GRAMMARS[id] : undefined;
  return grammar && [id, grammar];
}

/** What the owner reads above the code. */
export function languageName(language: string): string {
  if (!language) return "Code";
  if (language === "draft") return "Draft";
  if (/^(c\+\+|cpp|cc|hpp)$/i.test(language)) return "C++";
  return find(language)?.[1].name ?? language.slice(0, 24);
}

export const isDiff = (language: string) => find(language)?.[0] === "diff";

/** Longer code stays without colours, so that opening it never makes the app wait. */
const MAX_LENGTH = 60_000;

/** The code in coloured pieces. Joined again, they are exactly the code. */
export function highlight(source: string, language: string): Token[] {
  const grammar = find(language)?.[1];
  if (!grammar?.pattern || source.length > MAX_LENGTH) return [{ kind: "plain", text: source }];
  const tokens: Token[] = [];
  const add = (kind: TokenKind, text: string) => {
    const last = tokens.at(-1);
    if (!text) return;
    if (last?.kind === kind) last.text += text;
    else tokens.push({ kind, text });
  };
  let end = 0;
  for (const match of source.matchAll(grammar.pattern)) {
    const [text] = match;
    add("plain", source.slice(end, match.index));
    end = match.index + text.length;
    const [group = "plain"] =
      Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined) ?? [];
    add(group === "word" ? wordKind(text, source[end], grammar) : (group as TokenKind), text);
  }
  add("plain", source.slice(end));
  return tokens;
}

function wordKind(word: string, next: string | undefined, grammar: Grammar): TokenKind {
  if (grammar.keywords?.has(grammar.anyCase ? word.toLowerCase() : word)) return "keyword";
  if (next === "(") return "title";
  return /^[A-Z][A-Za-z0-9]*[a-z]/.test(word) ? "type" : "plain";
}

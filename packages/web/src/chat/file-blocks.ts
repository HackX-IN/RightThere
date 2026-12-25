export type OwnPart =
  { text: string } | { file: string; content: string } | { code: string; language: string };

/**
 * Code that the owner typed between fences, or the name of an added file and its content. "Look at
 * this:" is a sentence and no name, so what follows it is typed code.
 */
const BLOCK =
  /^(`{3,})([^\n`]*)\n([\s\S]*?)\n?^\1[ \t]*$|^([^\n`]{0,199}[^\n`:.?!\s])[ \t]*\n(`{3,})\n([\s\S]*?)\n\5$/gm;

/** A text file, written so that nothing inside it can end its block early. */
export function fileBlock(name: string, content: string): string {
  const runs = (content.match(/`+/g) ?? []).map((run) => run.length + 1);
  const fence = "`".repeat(Math.max(3, ...runs));
  return `${name}\n${fence}\n${content.trimEnd()}\n${fence}\n`;
}

/** Splits an owner's message into its words, its code and the files added to it. */
export function ownParts(message: string): OwnPart[] {
  const parts: OwnPart[] = [];
  let end = 0;
  const addText = (text: string) => {
    if (text.trim()) parts.push({ text: text.trim() });
  };
  for (const match of message.matchAll(BLOCK)) {
    const [whole, , language = "", code, file = "", , content = ""] = match;
    addText(message.slice(end, match.index));
    if (code === undefined) parts.push({ file, content });
    else parts.push({ code, language: language.trim().split(/\s/)[0] ?? "" });
    end = match.index + whole.length;
  }
  addText(message.slice(end));
  return parts;
}

export type OwnPiece = { text: string } | { code: string } | { link: string };

const PIECE = /`([^`\n]+)`|(https?:\/\/[^\s<>"'`]+)/g;

/** Code and links in a line that the owner typed. Everything else stays as it is. */
export function ownPieces(line: string): OwnPiece[] {
  const pieces: OwnPiece[] = [];
  let end = 0;
  for (const match of line.matchAll(PIECE)) {
    const [whole, code, bare = ""] = match;
    // The sentence goes on after an address, so its signs do not belong to it.
    const address = bare.replace(/[.,;:!?…]+$/, "").replace(/^([^(]*)\)+$/, "$1");
    if (match.index > end) pieces.push({ text: line.slice(end, match.index) });
    if (code !== undefined) pieces.push({ code });
    else pieces.push(URL.canParse(address) ? { link: address } : { text: address });
    end = match.index + (bare ? address.length : whole.length);
  }
  if (end < line.length) pieces.push({ text: line.slice(end) });
  return pieces;
}

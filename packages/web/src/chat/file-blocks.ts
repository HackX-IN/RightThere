export type OwnPart = { text: string } | { file: string; content: string };

const BLOCK = /^([^\n`]{1,200})\n(`{3,})\n([\s\S]*?)\n\2$/gm;

/** A text file, written so that nothing inside it can end its block early. */
export function fileBlock(name: string, content: string): string {
  const runs = (content.match(/`+/g) ?? []).map((run) => run.length + 1);
  const fence = "`".repeat(Math.max(3, ...runs));
  return `${name}\n${fence}\n${content.trimEnd()}\n${fence}\n`;
}

/** Splits an owner's message into its words and the files added to it. */
export function ownParts(message: string): OwnPart[] {
  const parts: OwnPart[] = [];
  let end = 0;
  const addText = (text: string) => {
    if (text.trim()) parts.push({ text: text.trim() });
  };
  for (const match of message.matchAll(BLOCK)) {
    addText(message.slice(end, match.index));
    parts.push({ file: match[1] ?? "", content: match[3] ?? "" });
    end = match.index + match[0].length;
  }
  addText(message.slice(end));
  return parts;
}

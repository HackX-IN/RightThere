/** What a bot can do inside a reply, until it has real tools. */
export type ReplyPart =
  | { type: "text"; text: string }
  | { type: "remember"; text: string }
  | { type: "artifact"; kind: ArtifactKind; title: string; content: string };

export const ARTIFACT_KINDS = ["document", "table", "chart", "html"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

const OPENERS = ["<remember>", "<artifact "];

/** Splits a streamed reply into the text to show and the blocks to act on. */
export class ReplyParser {
  #buffer = "";

  push(text: string): ReplyPart[] {
    this.#buffer += text;
    const parts: ReplyPart[] = [];
    while (this.#buffer) {
      const start = this.#nextBlock();
      if (start > 0) {
        parts.push({ type: "text", text: this.#buffer.slice(0, start) });
        this.#buffer = this.#buffer.slice(start);
      }
      const name = OPENERS.find((opener) => this.#buffer.startsWith(opener))
        ?.slice(1, -1)
        .trim();
      if (!name) break;
      const close = `</${name}>`;
      const end = this.#buffer.indexOf(close);
      if (end < 0) break;
      parts.push(toPart(this.#buffer.slice(0, end), close));
      this.#buffer = this.#buffer.slice(end + close.length);
    }
    return parts;
  }

  /** An unfinished block is shown as text, so nothing the bot wrote disappears. */
  end(): ReplyPart[] {
    const text = this.#buffer;
    this.#buffer = "";
    return text ? [{ type: "text", text }] : [];
  }

  /** Where the next block starts, or may start once more text has arrived. */
  #nextBlock(): number {
    for (let i = this.#buffer.indexOf("<"); i >= 0; i = this.#buffer.indexOf("<", i + 1)) {
      const rest = this.#buffer.slice(i);
      if (OPENERS.some((opener) => rest.startsWith(opener) || opener.startsWith(rest))) return i;
    }
    return this.#buffer.length;
  }
}

function toPart(block: string, close: string): ReplyPart {
  if (block.startsWith("<remember>")) {
    return { type: "remember", text: block.slice("<remember>".length).trim() };
  }
  const match = /^<artifact kind="([a-z]+)" title="([^"\n]{1,120})">([\s\S]*)$/.exec(block);
  const kind = ARTIFACT_KINDS.find((known) => known === match?.[1]);
  if (!match || !kind) return { type: "text", text: block + close };
  return { type: "artifact", kind, title: match[2] ?? "", content: (match[3] ?? "").trim() };
}

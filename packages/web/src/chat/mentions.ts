export interface MentionQuery {
  /** Where the @ is. */
  start: number;
  end: number;
  text: string;
}

/** The unfinished @name the caret is in, if any. An @ inside a word, as in an email, is not one. */
export function mentionQuery(draft: string, caret: number): MentionQuery | null {
  const match = /(?:^|[\s(])@([\p{L}\p{M}\p{N}._'-]{0,40})$/u.exec(draft.slice(0, caret));
  if (!match) return null;
  const text = match[1] ?? "";
  return { start: caret - text.length - 1, end: caret, text };
}

export function insertMention(draft: string, query: MentionQuery, name: string) {
  const before = `${draft.slice(0, query.start)}@${name} `;
  return { text: before + draft.slice(query.end).trimStart(), caret: before.length };
}

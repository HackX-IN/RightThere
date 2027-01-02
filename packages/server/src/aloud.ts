import type { Events } from "./events.ts";
import { isEcho } from "./meetings.ts";
import { speakable } from "./voices.ts";

/** More than this nobody wants to hear before they can answer. The rest is in the chat. */
export const MAX_SPOKEN = 3;
const LONGEST = 400;
/**
 * The start of a long first sentence, up to a comma, is spoken while the rest is still made. Signs
 * of a link or of emphasis could be cut in two, so nothing is cut after them.
 */
const FIRST_WORDS = /^([^[\]()*_`|<]{12,}?[,;:]) +(?=.{12})/s;

/**
 * What of a reply is read aloud: the sentences of its first paragraph. While it is still being written
 * only those that are certainly over count.
 */
export function spokenSentences(text: string, over: boolean): { said: string[]; over: boolean } {
  const start = text.trimStart();
  const end = start.search(/\n\s*\n|\n?```/);
  const isWhole = over || end >= 0;
  const all = (end >= 0 ? start.slice(0, end) : start).split(/(?<=[.?!।])\s+/);
  const [cut, firstWords] = FIRST_WORDS.exec(all[0] ?? "") ?? [];
  if (cut && firstWords) all.splice(0, 1, firstWords, (all[0] ?? "").slice(cut.length));
  if (!isWhole) all.pop();
  const said = all.map((sentence) => speakable(sentence).slice(0, LONGEST)).filter(Boolean);
  const most = MAX_SPOKEN + (cut ? 1 : 0);
  return { said: said.slice(0, most), over: isWhole || said.length >= most };
}

/** A reply as far as it is written. */
export type Written = (messageId: number) => { text: string; over: boolean };

/** Waits until one sentence of a reply can be spoken. Undefined when it has no more of them. */
export async function sentenceOf(
  { events, written }: { events: Pick<Events, "listen">; written: Written },
  messageId: number,
  place: number,
  signal: AbortSignal,
): Promise<string | undefined> {
  const news = events.listen(signal);
  // Listens before it looks, so that nothing written in between is missed.
  let next = news.next();
  try {
    for (;;) {
      const { text, over } = written(messageId);
      const spoken = spokenSentences(text, over);
      if (spoken.said[place] !== undefined || spoken.over) return spoken.said[place];
      const { done } = await next;
      signal.throwIfAborted();
      if (done) return undefined;
      next = news.next();
    }
  } finally {
    next.catch(() => {});
    void news.return(undefined);
  }
}

/** Waits until none of these replies is being written any more. */
export async function allWritten(
  { events, written }: { events: Pick<Events, "listen">; written: Written },
  messageIds: number[],
  signal: AbortSignal,
): Promise<void> {
  const news = events.listen(signal);
  let next = news.next();
  try {
    while (!messageIds.every((id) => written(id).over)) {
      const { done } = await next;
      signal.throwIfAborted();
      if (done) return;
      next = news.next();
    }
  } finally {
    next.catch(() => {});
    void news.return(undefined);
  }
}

const STOPS = new Set([
  ...["stop", "stop it", "stop that", "stop now", "stop please", "please stop", "stop talking"],
  ...["cancel", "cancel that", "cancel it", "never mind", "quiet", "be quiet"],
  ...[
    "रुको",
    "रुकिए",
    "रुक जाओ",
    "रुक जाइए",
    "बस",
    "बस करो",
    "बंद करो",
    "बंद करें",
    "चुप",
    "स्टॉप",
    "रोको",
    "रद्द करो",
  ],
  ...["நிறுத்து", "போதும்", "ruko", "bas"],
]);

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Whether the microphone only heard the bot itself, through the loudspeaker. */
export function isOwnVoice(heard: string, said: string): boolean {
  return (
    isEcho(heard, said) || ` ${wordsOf(said).join(" ")} `.includes(` ${wordsOf(heard).join(" ")} `)
  );
}

/** Whether the owner said nothing but stop. "Stop the timer at five" is a task like any other. */
export function saysStop(text: string): boolean {
  const words = wordsOf(text);
  // "Stop, stop, stop!" is one word said in a hurry.
  const once = words.filter((word, at) => word !== words[at - 1]);
  return STOPS.has(once.join(" "));
}

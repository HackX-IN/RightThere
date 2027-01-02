import { z } from "zod";
import type { Bounds } from "./screen-rules.ts";
import { NotStartedError } from "./tool-source.ts";

/** The name of the tool, in the tools for programs and in those for the screen. */
export const POINT = "point";
/** Long enough to read the label and find the place. The desktop app counts it. */
export const POINT_SECONDS = 12;
export const MAX_LABEL = 80;
const ANSWER_MS = 5_000;

export interface Highlight {
  botId: string;
  /** Left, top, width and height as the system counts them: pixels on Windows, points on macOS. */
  box: Bounds;
  label: string;
}
/** Shows where something is. Throws `NotStartedError` when nothing was shown. */
export type Point = (highlight: Highlight, signal?: AbortSignal) => Promise<void>;

/** The desktop app at the other end of the pipe. */
export interface GuidePort {
  postMessage(message: unknown): void;
}
const shownMessage = z.object({ type: z.literal("guided"), id: z.int(), shown: z.boolean() });

export const labelInput = {
  type: "string",
  minLength: 1,
  maxLength: MAX_LABEL,
  description: "What the owner should see there, in a few words, such as: Save button.",
};
export const POINTED = `The owner sees a box around it for ${POINT_SECONDS} seconds, or until they press Esc. Nothing was clicked. Also say in words where it is.`;

/** One line without anything that turns or hides text, because the label stands over other programs. */
export const plainLabel = (text: string) =>
  text
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\p{Z}]+/gu, " ")
    .trim()
    .slice(0, MAX_LABEL);

/**
 * Asks the desktop app to draw a box over the screen. It is the only one that can, and it can only
 * draw: nothing goes to the program underneath (decision 77).
 */
export class Guide {
  readonly #port: GuidePort;
  readonly #nameOf: (botId: string) => string;
  readonly #waiting = new Map<number, (shown: boolean) => void>();
  #last = 0;

  constructor(port: GuidePort, nameOf: (botId: string) => string) {
    this.#port = port;
    this.#nameOf = nameOf;
  }

  /** Whether this message from the desktop app was an answer to a highlight. */
  heard(message: unknown): boolean {
    const said = shownMessage.safeParse(message);
    if (!said.success) return false;
    this.#waiting.get(said.data.id)?.(said.data.shown);
    return true;
  }

  point: Point = async ({ botId, box, label }, signal) => {
    signal?.throwIfAborted();
    const text = plainLabel(label);
    if (!text) throw new NotStartedError("The label is empty.");
    const id = ++this.#last;
    const shown = await new Promise<boolean>((resolve) => {
      const done = (answer: boolean) => {
        clearTimeout(late);
        this.#waiting.delete(id);
        resolve(answer);
      };
      const late = setTimeout(() => done(false), ANSWER_MS);
      this.#waiting.set(id, done);
      // The owner always reads who points there: a label can be wrong, or be made to mislead.
      const from = plainLabel(this.#nameOf(botId)).slice(0, 40);
      const seconds = POINT_SECONDS;
      this.#port.postMessage({ type: "guide", id, box, label: text, from, seconds });
    });
    if (!shown) throw new NotStartedError("The box could not be shown on the owner's screen.");
  };
}

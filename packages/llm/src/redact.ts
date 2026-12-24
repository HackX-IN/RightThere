export const REDACTED_EMAIL = "[private email]";

/**
 * Removes an email address from streamed text, also when it is split over several pieces. It catches
 * the address and its common spellings. A model could still hint at it in other words.
 */
export class EmailRedactor {
  readonly #needles: string[];
  #held = "";

  constructor(email: string) {
    const [local = "", domain = ""] = email.toLowerCase().split("@");
    this.#needles = ["@", "%40", " @ ", " at ", " (at) ", "(at)", " [at] ", "[at]"].map(
      (at) => local + at + domain,
    );
  }

  /** Returns the text that is safe to show now and keeps back what may be the start of a match. */
  push(text: string): string {
    this.#held += text;
    let output = "";
    let position = 0;
    while (position < this.#held.length) {
      const rest = this.#held.slice(position, position + this.#longest()).toLowerCase();
      const match = this.#needles.find((needle) => rest.startsWith(needle));
      if (match) {
        output += REDACTED_EMAIL;
        position += match.length;
      } else if (this.#needles.some((needle) => needle.startsWith(rest))) {
        break;
      } else {
        output += this.#held[position];
        position++;
      }
    }
    this.#held = this.#held.slice(position);
    return output;
  }

  /** Returns what was kept back, once no more text will come. */
  end(): string {
    const rest = this.#held;
    this.#held = "";
    return rest;
  }

  #longest(): number {
    return Math.max(...this.#needles.map((needle) => needle.length));
  }
}

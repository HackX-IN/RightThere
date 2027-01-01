import { COMPOSIO_APPS } from "./app-catalog.ts";
import { type ComposioAnswer, readComposioAnswer } from "./composio.ts";
import type { Events } from "./events.ts";
import type { Toolbox } from "./toolbox.ts";

type Accounts = ComposioAnswer["accounts"];

/** Not asked again this soon: one change on the page can ask several times. */
const FRESH_MS = 5_000;

/**
 * The connected accounts, answered from what was heard last so that the page never waits, and asked
 * again behind it. Kept in memory only: account names are often email addresses.
 */
export class ComposioAccounts {
  readonly #toolbox: Toolbox;
  readonly #events: Events;
  readonly #known = new Map<string, { accounts: Accounts; at: number }>();
  readonly #asking = new Map<string, Promise<Accounts>>();

  constructor(toolbox: Toolbox, events: Events) {
    this.#toolbox = toolbox;
    this.#events = events;
  }

  async list(sourceId: string): Promise<Accounts> {
    const known = this.#known.get(sourceId);
    if (!known) return this.#ask(sourceId);
    if (Date.now() - known.at > FRESH_MS) {
      // A failure empties the memory, and the page then asks and shows what went wrong.
      this.#ask(sourceId).catch(() => this.#events.changed());
    }
    return known.accounts;
  }

  /** After a change that makes what was heard wrong. */
  forget(sourceId: string): void {
    this.#known.delete(sourceId);
    this.#asking.delete(sourceId);
  }

  #ask(sourceId: string): Promise<Accounts> {
    const running = this.#asking.get(sourceId);
    if (running) return running;
    const list = COMPOSIO_APPS.map(({ slug }) => ({ name: slug, action: "list" as const }));
    const asking: Promise<Accounts> = this.#toolbox
      .composio(sourceId, list)
      .then(({ status, result }) => {
        if (status !== "done") throw new Error(result.slice(0, 300));
        const { accounts } = readComposioAnswer(result);
        const before = this.#known.get(sourceId);
        // Nobody is told about an answer that was overtaken by a change.
        if (this.#asking.get(sourceId) === asking) {
          this.#known.set(sourceId, { accounts, at: Date.now() });
          if (before && JSON.stringify(before.accounts) !== JSON.stringify(accounts)) {
            this.#events.changed();
          }
        }
        return accounts;
      })
      .catch((error: unknown) => {
        this.#known.delete(sourceId);
        throw error;
      })
      .finally(() => {
        if (this.#asking.get(sourceId) === asking) this.#asking.delete(sourceId);
      });
    this.#asking.set(sourceId, asking);
    return asking;
  }
}

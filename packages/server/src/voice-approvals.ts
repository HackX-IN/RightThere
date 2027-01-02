import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { saysStop } from "./aloud.ts";
import type { Db } from "./db.ts";
import { settings } from "./schema.ts";
import type { Toolbox } from "./toolbox.ts";
import {
  answered,
  type Heard,
  type Spoken,
  spokenAction,
  type VoiceLimit,
  voiceLimit,
  within,
} from "./voice-tiers.ts";

const SETTING = "voice-approvals";
/** After the read-back has ended. */
export const ANSWER_MS = 30_000;
/** The loudspeaker may still be saying the last word. */
const ECHO_MS = 400;
/** For the moment in which the owner sees that they approved, and can take it back. */
const GRANT_MS = 15_000;
const MAX_TRIES = 3;

interface Offer extends Spoken {
  token: string;
  approvalId: string;
  /** Of exactly what was read aloud. */
  action: string;
  readAt?: number;
  tries: number;
  grantedAt?: number;
}

export function readVoiceLimit(db: Db): VoiceLimit {
  const row = db.select().from(settings).where(eq(settings.name, SETTING)).get();
  // Without a choice only what is easily undone. One that cannot be read allows nothing.
  return row ? (voiceLimit.safeParse(row.value).data ?? "off") : "low";
}

export function saveVoiceLimit(db: Db, value: VoiceLimit): void {
  db.insert(settings)
    .values({ name: SETTING, value })
    .onConflictDoUpdate({ target: settings.name, set: { value } })
    .run();
}

/**
 * Approvals that the owner speaks (decision 79). One action is read aloud and gets a token that is
 * good for that action alone, once, for 30 seconds. All of it is in memory, so a restart ends it.
 */
export class VoiceApprovals {
  readonly #db: Db;
  readonly #toolbox: Toolbox;
  /** Only one action is asked about at a time, so an answer can never mean another one. */
  #offer: Offer | undefined;
  /** How often each action was asked about, so that a noisy room does not make it go on for ever. */
  readonly #asked = new Map<string, number>();

  constructor(db: Db, toolbox: Toolbox) {
    this.#db = db;
    this.#toolbox = toolbox;
  }

  /**
   * The next waiting action of these replies, to be read aloud. "click" when something waits that
   * the voice may not approve. Only for replies to something the owner said.
   */
  next(messageIds: number[]): Offer | "click" | undefined {
    this.#offer = undefined;
    const limit = readVoiceLimit(this.#db);
    let isLeft = false;
    this.#toolbox.expire();
    for (const { id } of this.#toolbox.forMessages(messageIds)) {
      const card = this.#toolbox.spokenCard(id);
      if (!card) continue;
      isLeft = true;
      const tries = this.#asked.get(id) ?? 0;
      const spoken = tries < MAX_TRIES ? spokenAction(card) : undefined;
      if (!spoken || !within(spoken.tier, limit)) continue;
      this.#asked.set(id, tries + 1);
      const { action } = card;
      this.#offer = { ...spoken, token: randomUUID(), approvalId: id, action, tries };
      return this.#offer;
    }
    return isLeft ? "click" : undefined;
  }

  /** The offer that this token names. Undefined when it is over, used, or not the last one. */
  offered(token: string): Offer | undefined {
    return this.#offer?.token === token ? this.#offer : undefined;
  }

  /** The read-back was heard to its end. Before that no answer counts. */
  read(token: string): void {
    const offer = this.offered(token);
    if (offer) offer.readAt ??= Date.now() + ECHO_MS;
  }

  /** `text` was said into the microphone by whoever called, with the keys held for what is risky. */
  hear(token: string, text: string, startedAt: number): Heard | "stop" | "late" {
    const offer = this.offered(token);
    if (!offer || offer.grantedAt) return "late";
    const heard = answered(text, offer);
    if (heard === "yes") {
      if (!offer.readAt || startedAt < offer.readAt) return this.#end("again");
      if (startedAt > offer.readAt + ANSWER_MS || !this.#isSame(offer)) return this.#end("late");
      offer.grantedAt = Date.now();
      return "yes";
    }
    if (heard === "no") return "no";
    return this.#end(saysStop(text) ? "stop" : heard);
  }

  /** Uses the approval up. Returns the approval that may now be carried out, and who gave it. */
  take(token: string): { id: string; by: string } | undefined {
    const offer = this.offered(token);
    this.#offer = undefined;
    if (!offer?.grantedAt || Date.now() - offer.grantedAt > GRANT_MS) return undefined;
    if (!this.#isSame(offer)) return undefined;
    return { id: offer.approvalId, by: `owner, by voice (${RISKS[offer.tier]})` };
  }

  /** Uses the offer up for a no. */
  refuse(token: string): { id: string; by: string } | undefined {
    const offer = this.offered(token);
    this.#offer = undefined;
    return offer && { id: offer.approvalId, by: "owner, by voice" };
  }

  #end<T>(outcome: T): T {
    this.#offer = undefined;
    return outcome;
  }

  /** The action, its tool, the owner's setting: all still as they were when it was read aloud. */
  #isSame({ approvalId, action, tier, say }: Offer): boolean {
    const card = this.#toolbox.spokenCard(approvalId);
    const now = card?.action === action ? spokenAction(card) : undefined;
    return now?.say === say && now.tier === tier && within(tier, readVoiceLimit(this.#db));
  }
}

const RISKS = { low: "low risk", medium: "medium risk", high: "high risk", pay: "payment" };

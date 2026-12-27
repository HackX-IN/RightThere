import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Chat } from "./chat.ts";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { approvals, bots, messages, triggerRuns, triggers } from "./schema.ts";
import { type Toolbox, ToolboxError } from "./toolbox.ts";

const CHECK_MS = 5 * 60_000;
const LOOK_TIMEOUT_MS = 60_000;
const MAX_TRIGGERS = 50;
/** So a sender that loops cannot use up the owner's plan. */
export const MAX_RUNS_PER_DAY = 50;
const MAX_EVENT_CHARS = 16_000;
const MAX_PREVIEW_CHARS = 600;
const MAX_MAILS = 10;
const MAX_SEEN = 200;
/** Bots after the first one. */
const MAX_STEPS = 4;

const fields = z.object({
  botId: z.uuid(),
  title: z.string().trim().min(1).max(80),
  task: z.string().trim().min(1).max(4000),
  only: z.string().trim().max(200).default(""),
  steps: z
    .array(z.object({ botId: z.uuid(), task: z.string().trim().min(1).max(4000) }))
    .max(MAX_STEPS)
    .default([]),
});
export const triggerFields = z.discriminatedUnion("kind", [
  fields.extend({ kind: z.literal("webhook") }),
  fields.extend({
    kind: z.literal("email"),
    account: z.string().max(120).nullable().default(null),
    query: z.string().trim().max(200).default(""),
  }),
]);
type Fields = z.infer<typeof triggerFields>;
type Row = typeof triggers.$inferSelect;

export interface Mail {
  id: string;
  from: string;
  subject: string;
  at: string;
  preview: string;
}

const word = (value: unknown, most = 300): string =>
  typeof value === "string" ? value.slice(0, most) : "";

/**
 * Reads what Composio answered. Its exact shape is not published, so it is searched rather than
 * expected: a mail is an object with a message id.
 */
export function readMails(text: string): Mail[] {
  const mails = new Map<string, Mail>();
  const walk = (node: unknown, depth: number): void => {
    if (depth > 12 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const one of node) walk(one, depth + 1);
      return;
    }
    const fields = node as Record<string, unknown>;
    if (fields.successful === false) throw new ToolboxError(word(fields.error) || "Gmail failed.");
    const id = word(fields.messageId) || word(fields.message_id);
    if (id) {
      const preview = (fields.preview ?? {}) as Record<string, unknown>;
      mails.set(id, {
        id,
        from: word(fields.sender) || word(fields.from),
        subject: word(fields.subject) || word(preview.subject),
        at: word(fields.messageTimestamp),
        preview:
          word(preview.body, MAX_PREVIEW_CHARS) ||
          word(fields.snippet, MAX_PREVIEW_CHARS) ||
          word(fields.messageText, MAX_PREVIEW_CHARS),
      });
      return;
    }
    for (const value of Object.values(fields)) walk(value, depth + 1);
  };
  const start = text.indexOf("{");
  let answer: unknown;
  try {
    answer = JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
  } catch {
    throw new ToolboxError("Gmail gave an answer that could not be read.");
  }
  walk(answer, 0);
  return [...mails.values()];
}

/** Whether what arrived holds one of the words, or none are asked for. */
export function matches(text: string, only: string): boolean {
  const words = only
    .toLowerCase()
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
  const all = text.toLowerCase();
  return words.length === 0 || words.some((word) => all.includes(word));
}

/** The bots of a flow, each once. */
const membersOf = ({ botId, steps }: { botId: string; steps: { botId: string }[] }) => [
  ...new Set([botId, ...steps.map((step) => step.botId)]),
];

const hash = (key: string) => createHash("sha256").update(key).digest();

export class Triggers {
  readonly #db: Db;
  readonly #chat: Chat;
  readonly #events: Events;
  readonly #toolbox: Toolbox;
  /** Where this server is reached. */
  readonly #origin: () => string;
  #timer: NodeJS.Timeout | undefined;
  #looking = false;
  readonly #stopped = new AbortController();

  constructor(db: Db, chat: Chat, events: Events, toolbox: Toolbox, origin: () => string) {
    this.#db = db;
    this.#chat = chat;
    this.#events = events;
    this.#toolbox = toolbox;
    this.#origin = origin;
    chat.whenDone((messageId) => {
      try {
        this.#goOn(messageId);
      } catch {
        // A flow that cannot go on must not fail the reply that just ended.
      }
    });
  }

  start(): void {
    void this.check();
    this.#timer = setInterval(() => void this.check(), CHECK_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#stopped.abort();
  }

  /** Without the hash of a key and the list of mail ids, which the page has no use for. */
  list() {
    return this.#rows().map(({ secretHash, seen, ...row }) => row);
  }

  runs(triggerId: string) {
    return this.#db
      .select({
        id: triggerRuns.id,
        at: triggerRuns.at,
        messageId: triggerRuns.messageId,
        threadId: messages.threadId,
        status: messages.status,
      })
      .from(triggerRuns)
      .leftJoin(messages, eq(messages.id, triggerRuns.messageId))
      .where(eq(triggerRuns.triggerId, triggerId))
      .orderBy(desc(triggerRuns.id))
      .limit(50)
      .all();
  }

  add(input: Fields): { id: string; address: string | null } {
    if (this.#rows().length >= MAX_TRIGGERS) throw new ToolboxError("There are too many triggers.");
    this.#requireBots(input);
    const key = input.kind === "webhook" ? randomBytes(24).toString("base64url") : null;
    const { id } = this.#db
      .insert(triggers)
      .values({ ...input, secretHash: key && hash(key).toString("hex") })
      .returning({ id: triggers.id })
      .get();
    this.#events.changed();
    if (!key) void this.check();
    return { id, address: key && this.#address(id, key) };
  }

  update(id: string, input: Fields): void {
    const old = this.#require(id);
    if (old.kind !== input.kind) throw new ToolboxError("A trigger keeps its kind.");
    this.#requireBots(input);
    const others = String(membersOf(input)) !== String(membersOf(old));
    // Another search or account finds other mail, which is not new.
    const other =
      input.kind === "email" && (input.query !== old.query || input.account !== old.account);
    this.#save(id, {
      botId: input.botId,
      title: input.title,
      task: input.task,
      only: input.only,
      steps: input.steps,
      ...(input.kind === "email" && { account: input.account, query: input.query }),
      ...((other || input.botId !== old.botId) && { seen: null, problem: null }),
      // Its chat holds the bots of the flow, so other bots need another chat.
      ...(others && { threadId: null }),
    });
    this.#events.changed();
    if (input.kind === "email") void this.check();
  }

  setOn(id: string, on: boolean): void {
    this.#require(id);
    // Mail that came while it was off is not new when it is turned on again.
    this.#save(id, { on, ...(on && { seen: null, problem: null }) });
    this.#events.changed();
    if (on) void this.check();
  }

  /** A new key for a webhook. The old address stops working. */
  newAddress(id: string): { address: string } {
    if (this.#require(id).kind !== "webhook") throw new ToolboxError("Only a webhook has one.");
    const key = randomBytes(24).toString("base64url");
    this.#save(id, { secretHash: hash(key).toString("hex") });
    return { address: this.#address(id, key) };
  }

  remove(id: string): void {
    this.#db.delete(triggers).where(eq(triggers.id, id)).run();
    this.#events.changed();
  }

  /** What a call to a webhook's address gets back. A wrong key and no trigger look the same. */
  fire(id: string, key: string, body: string): 202 | 404 | 429 {
    const row = this.#db.select().from(triggers).where(eq(triggers.id, id)).get();
    const known = Buffer.from(row?.secretHash ?? "", "hex");
    if (!row?.on || known.length !== 32 || !timingSafeEqual(hash(key), known)) return 404;
    if (!matches(body, row.only)) return 202;
    if (!this.#free(row)) return 429;
    this.#run(row, body.slice(0, MAX_EVENT_CHARS) || "(The call had no content.)");
    return 202;
  }

  /** Looks for new mail for every email trigger, one after another. */
  async check(): Promise<void> {
    if (this.#looking) return;
    this.#looking = true;
    try {
      for (const row of this.#rows()) {
        if (row.kind !== "email" || !row.on || this.#stopped.signal.aborted) continue;
        try {
          await this.#look(row);
        } catch (error) {
          // One that cannot look must not stop the others.
          this.#tell(row, error instanceof ToolboxError ? error.message : "Could not check.");
        }
      }
    } finally {
      this.#looking = false;
    }
  }

  async #look(row: Row): Promise<void> {
    const bot = this.#db.select().from(bots).where(eq(bots.id, row.botId)).get();
    if (!bot) return;
    const answer = await this.#toolbox.findEmails(
      bot.id,
      row.account,
      `in:inbox newer_than:2d ${row.query}`.trim(),
      AbortSignal.any([this.#stopped.signal, AbortSignal.timeout(LOOK_TIMEOUT_MS)]),
    );
    if (answer.status !== "done") {
      throw new ToolboxError(`Gmail could not be checked: ${answer.result.slice(0, 300)}`);
    }
    const mails = readMails(answer.result);
    // The owner may have changed or removed it while Gmail was answering.
    const now = this.#db.select().from(triggers).where(eq(triggers.id, row.id)).get();
    if (!now?.on || now.query !== row.query || now.account !== row.account) return;
    if (now.botId !== row.botId) return;
    this.#tell(now, null);
    const seen = new Set(now.seen ?? []);
    const fresh = now.seen
      ? mails.filter(
          (mail) =>
            !seen.has(mail.id) && matches(`${mail.from} ${mail.subject} ${mail.preview}`, now.only),
        )
      : [];
    // While a run is open or the day is full, mail stays new and is picked up later.
    if (fresh.length > 0 && !this.#free(now)) return;
    const all = [...new Set([...(now.seen ?? []), ...mails.map(({ id }) => id)])];
    this.#db.transaction(() => {
      this.#save(now.id, { seen: all.slice(-MAX_SEEN) });
      if (fresh.length === 0) return;
      this.#toolbox.noteEmailRead(bot.name, answer.source);
      const shown = fresh.slice(0, MAX_MAILS);
      const rest = fresh.length - shown.length;
      this.#run(
        now,
        `${JSON.stringify(shown, null, 1)}${rest > 0 ? `\nAnd ${rest} more new mails.` : ""}`,
      );
    });
  }

  /** Gives the next bot of a flow its turn, once the one before has said its last word. */
  #goOn(messageId: number): void {
    const reply = this.#db.select().from(messages).where(eq(messages.id, messageId)).get();
    if (reply?.via !== "trigger" || reply.status !== "done") return;
    const row = this.#db.select().from(triggers).where(eq(triggers.threadId, reply.threadId)).get();
    if (!row?.on) return;
    const run = this.#latest(row.id);
    if (!run?.messageId || reply.id < run.messageId) return;
    const current = run.step === 0 ? row : row.steps[run.step - 1];
    const next = row.steps[run.step];
    if (!next || reply.botId !== current?.botId || this.#waits(reply.threadId, run.messageId)) {
      return;
    }
    try {
      const id = this.#chat.startTask(reply.threadId, next.botId, next.task, "trigger");
      this.#db
        .update(triggerRuns)
        .set({ step: run.step + 1, messageId: id })
        .where(eq(triggerRuns.id, run.id))
        .run();
    } catch {
      this.#tell(row, "A bot of this flow is gone. Open it and choose another.");
    }
  }

  #latest(triggerId: string) {
    return this.#db
      .select()
      .from(triggerRuns)
      .where(eq(triggerRuns.triggerId, triggerId))
      .orderBy(desc(triggerRuns.id))
      .limit(1)
      .get();
  }

  /** Whether something in the chat still waits for the owner's yes. */
  #waits(threadId: string, since = 0): boolean {
    return Boolean(
      this.#db
        .select({ id: approvals.id })
        .from(approvals)
        .where(
          and(
            eq(approvals.threadId, threadId),
            eq(approvals.status, "waiting"),
            gte(approvals.messageId, since),
          ),
        )
        .limit(1)
        .get(),
    );
  }

  /** Whether a run may start: none is open, and the day's share is not used up. */
  #free(row: Row): boolean {
    const triggerId = row.id;
    // A flow that waits for the owner in the middle is still open.
    const last = this.#latest(triggerId);
    if (last && row.threadId && last.step < row.steps.length && this.#waits(row.threadId)) {
      return false;
    }
    const open = this.#db
      .select({ id: messages.id })
      .from(triggerRuns)
      .innerJoin(messages, eq(messages.id, triggerRuns.messageId))
      .where(
        and(eq(triggerRuns.triggerId, triggerId), inArray(messages.status, ["queued", "running"])),
      )
      .limit(1)
      .get();
    if (open) return false;
    const today = this.#db
      .select({ count: count() })
      .from(triggerRuns)
      .where(and(eq(triggerRuns.triggerId, triggerId), gt(triggerRuns.at, Date.now() - 86_400_000)))
      .get();
    return (today?.count ?? 0) < MAX_RUNS_PER_DAY;
  }

  #run(row: Row, event: string): void {
    const [first = row.botId, ...others] = membersOf(row);
    const threadId = row.threadId ?? this.#chat.newThread(first, row.title, others);
    this.#save(row.id, { threadId });
    const messageId = this.#chat.startTask(threadId, row.botId, row.task, "trigger", event);
    this.#db.insert(triggerRuns).values({ triggerId: row.id, messageId }).run();
    this.#events.changed();
  }

  #tell(row: Row, problem: string | null): void {
    if (row.problem === problem) return;
    this.#save(row.id, { problem });
    this.#events.changed();
  }

  #save(id: string, values: Partial<typeof triggers.$inferInsert>): void {
    this.#db.update(triggers).set(values).where(eq(triggers.id, id)).run();
  }

  #rows(): Row[] {
    return this.#db.select().from(triggers).orderBy(asc(triggers.createdAt)).all();
  }

  #address(id: string, key: string): string {
    return `${this.#origin()}/hooks/${id}/${key}`;
  }

  #requireBots(input: Fields): void {
    for (const id of membersOf(input)) {
      if (!this.#db.select().from(bots).where(eq(bots.id, id)).get()) {
        throw new ToolboxError("This bot was deleted.");
      }
    }
  }

  #require(id: string): Row {
    const row = this.#db.select().from(triggers).where(eq(triggers.id, id)).get();
    if (!row) throw new ToolboxError("This trigger was removed.");
    return row;
  }
}

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { APP_LOOKS, isLook } from "./app-catalog.ts";
import type { Chat } from "./chat.ts";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { approvals, bots, messages, triggerRuns, triggers } from "./schema.ts";
import { type Toolbox, ToolboxError } from "./toolbox.ts";
import {
  type Fetch,
  type Found,
  LOOK_NAMES,
  lookAtPage,
  lookInFolder,
  lookInput,
  readLook,
  watchable,
  withWords,
} from "./trigger-sources.ts";

const CHECK_MS = 5 * 60_000;
/** Somebody else's website is asked less often. */
const PAGE_MS = 15 * 60_000;
const LOOK_TIMEOUT_MS = 60_000;
const MAX_TRIGGERS = 50;
/** So a sender that loops cannot use up the owner's plan. */
export const MAX_RUNS_PER_DAY = 50;
const MAX_EVENT_CHARS = 16_000;
/** How many new files are opened to look for the words of a condition. */
const MAX_READ = 50;
/** How many new things one run is about. */
const MAX_SHOWN = 10;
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
const account = z.string().max(120).nullable().default(null);
const search = z.string().trim().max(200);
const webAddress = z
  .url({ protocol: /^https?$/, error: "Give a web address that starts with https://." })
  .max(1000);
export const triggerFields = z.discriminatedUnion("kind", [
  fields.extend({ kind: z.literal("webhook") }),
  fields.extend({ kind: z.literal("email"), account, query: search.default("") }),
  fields.extend({ kind: z.literal("calendar"), account, query: z.enum(["10", "30", "60"]) }),
  fields.extend({ kind: z.literal("slack"), account, query: search.min(1) }),
  fields.extend({ kind: z.literal("github"), account, query: search.min(1) }),
  fields.extend({ kind: z.literal("page"), query: webAddress }),
  fields.extend({ kind: z.literal("folder"), query: z.string().trim().min(1).max(1000) }),
]);
type Fields = z.infer<typeof triggerFields>;
type Row = typeof triggers.$inferSelect;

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
  #looking: Promise<void> | undefined;
  #again = false;
  /** When each page was last asked for. */
  readonly #asked = new Map<string, number>();
  readonly #dataDir: string;
  readonly #fetch: Fetch | undefined;
  readonly #stopped = new AbortController();

  constructor(
    db: Db,
    chat: Chat,
    events: Events,
    toolbox: Toolbox,
    origin: () => string,
    { dataDir, fetch }: { dataDir: string; fetch?: Fetch },
  ) {
    this.#db = db;
    this.#chat = chat;
    this.#events = events;
    this.#toolbox = toolbox;
    this.#origin = origin;
    this.#dataDir = dataDir;
    this.#fetch = fetch;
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

  /** Without the hash of a key and the list of what was seen, which the page has no use for. */
  list() {
    return this.#rows().map(({ secretHash, seen, ...row }) => ({
      ...row,
      last: this.runs(row.id, 1)[0] ?? null,
    }));
  }

  runs(triggerId: string, most = 50) {
    return this.#db
      .select({
        id: triggerRuns.id,
        at: triggerRuns.at,
        step: triggerRuns.step,
        messageId: triggerRuns.messageId,
        threadId: messages.threadId,
        status: messages.status,
      })
      .from(triggerRuns)
      .leftJoin(messages, eq(messages.id, triggerRuns.messageId))
      .where(eq(triggerRuns.triggerId, triggerId))
      .orderBy(desc(triggerRuns.id))
      .limit(most)
      .all();
  }

  async add(given: Fields): Promise<{ id: string; address: string | null }> {
    const input = await this.#checked(given);
    if (this.#rows().length >= MAX_TRIGGERS) throw new ToolboxError("There are too many triggers.");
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

  async update(id: string, given: Fields): Promise<void> {
    const input = await this.#checked(given);
    const old = this.#require(id);
    if (old.kind !== input.kind) throw new ToolboxError("A trigger keeps its kind.");
    const others = String(membersOf(input)) !== String(membersOf(old));
    const query = "query" in input ? input.query : "";
    const account = "account" in input ? input.account : null;
    // Another search or account finds other things, which are not new.
    const other = query !== old.query || account !== old.account;
    this.#save(id, {
      botId: input.botId,
      title: input.title,
      task: input.task,
      only: input.only,
      steps: input.steps,
      ...{ account, query },
      ...((other || input.botId !== old.botId) && { seen: null, problem: null }),
      // Its chat holds the bots of the flow, so other bots need another chat.
      ...(others && { threadId: null }),
    });
    this.#asked.delete(id);
    this.#events.changed();
    void this.check();
  }

  setOn(id: string, on: boolean): void {
    this.#require(id);
    // What came while it was off is not new when it is turned on again.
    this.#asked.delete(id);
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

  /** Runs it now with the newest thing there is, seen or not, so that the owner can watch it work. */
  async tryOut(id: string): Promise<void> {
    const row = this.#require(id);
    if (!row.on) throw new ToolboxError("Turn it on first.");
    let event = "(You started this to try it. A real call brings its own content.)";
    if (row.kind !== "webhook") {
      this.#asked.delete(id);
      const signal = AbortSignal.any([this.#stopped.signal, AbortSignal.timeout(LOOK_TIMEOUT_MS)]);
      const looked = await this.#find(row, row.botId, signal, true);
      const newest = looked?.found[0];
      if (!looked || !newest) throw new ToolboxError("There is nothing to try it with yet.");
      const { shown } = row.kind === "folder" ? await withWords(row.query, newest) : newest;
      const bot = this.#db.select().from(bots).where(eq(bots.id, row.botId)).get();
      this.#toolbox.noteLook(bot?.name ?? "", looked.source, looked.tool);
      event = JSON.stringify([shown], null, 1).slice(0, MAX_EVENT_CHARS);
    }
    const now = this.#require(id);
    if (!now.on || !this.#free(now)) throw new ToolboxError("It is still busy. Try again later.");
    this.#run(now, event);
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

  /** Looks for news for every trigger that has to look, one after another. */
  check(): Promise<void> {
    // One that was added during a look gets its first look right after it, not a round later.
    this.#again = true;
    this.#looking ??= this.#lookAtAll();
    return this.#looking;
  }

  async #lookAtAll(): Promise<void> {
    // Without this, a look with nothing to do would end before it is remembered.
    await Promise.resolve();
    try {
      while (this.#again) {
        this.#again = false;
        for (const row of this.#rows()) {
          if (row.kind === "webhook" || !row.on || this.#stopped.signal.aborted) continue;
          try {
            await this.#look(row);
          } catch (error) {
            // One that cannot look must not stop the others.
            this.#tell(row, error instanceof ToolboxError ? error.message : "Could not check.");
          }
        }
      }
    } finally {
      this.#looking = undefined;
    }
  }

  async #look(row: Row): Promise<void> {
    const bot = this.#db.select().from(bots).where(eq(bots.id, row.botId)).get();
    if (!bot) return;
    const signal = AbortSignal.any([this.#stopped.signal, AbortSignal.timeout(LOOK_TIMEOUT_MS)]);
    const looked = await this.#find(row, bot.id, signal);
    if (!looked) return;
    const { source, tool, found } = looked;
    const known = this.#db.select().from(triggers).where(eq(triggers.id, row.id)).get()?.seen;
    const seen = new Set(known ?? []);
    const added = known ? found.filter(({ id }) => !seen.has(id)) : [];
    // The words of a file are read only once it is known to be new.
    const read = await Promise.all(
      added.map((one, at) =>
        row.kind === "folder" && at < MAX_READ ? withWords(row.query, one) : one,
      ),
    );
    // The owner may have changed, stopped or removed it in the meantime.
    const now = this.#db.select().from(triggers).where(eq(triggers.id, row.id)).get();
    if (!now?.on || now.query !== row.query || now.account !== row.account) return;
    if (now.botId !== row.botId) return;
    this.#tell(now, null);
    // Turned off and on again, everything that is there counts as known.
    const fresh = now.seen
      ? read.filter(({ shown }) => matches(Object.values(shown).join(" "), now.only))
      : [];
    // While a run is open or the day is full, it stays new and is picked up later.
    if (fresh.length > 0 && !this.#free(now)) return;
    const ids = found.map(({ id }) => id);
    // A folder is seen whole each time, so what is gone from it can be forgotten.
    const all =
      row.kind === "folder" ? ids : [...new Set([...(now.seen ?? []), ...ids])].slice(-MAX_SEEN);
    this.#db.transaction(() => {
      this.#save(now.id, { seen: all });
      if (fresh.length === 0) return;
      this.#toolbox.noteLook(bot.name, source, tool);
      const shown = fresh.slice(0, MAX_SHOWN).map((one) => one.shown);
      const rest = fresh.length - shown.length;
      const more = rest > 0 ? `\nAnd ${rest} more.` : "";
      this.#run(now, `${JSON.stringify(shown, null, 1).slice(0, MAX_EVENT_CHARS)}${more}`);
    });
  }

  /** What is there now, or nothing when it is too soon to ask again. */
  async #find(
    row: Row,
    botId: string,
    signal: AbortSignal,
    wide = false,
  ): Promise<{ source: string; tool: string; found: Found[] } | undefined> {
    if (row.kind === "folder") {
      return { source: "This computer", tool: "folder", found: await lookInFolder(row.query) };
    }
    if (row.kind === "page") {
      if (Date.now() - (this.#asked.get(row.id) ?? 0) < PAGE_MS) return undefined;
      this.#asked.set(row.id, Date.now());
      return {
        source: "Web",
        tool: "page",
        found: await lookAtPage(row.query, signal, this.#fetch),
      };
    }
    if (!isLook(row.kind)) return undefined;
    const input = lookInput(row.kind, row.query, Date.now(), wide);
    const answer = await this.#toolbox.look(botId, row.kind, row.account, input, signal);
    const name = LOOK_NAMES[row.kind];
    if (answer.status !== "done") {
      throw new ToolboxError(`${name} could not be checked: ${answer.result.slice(0, 300)}`);
    }
    return {
      source: answer.source,
      tool: APP_LOOKS[row.kind],
      found: readLook(row.kind, answer.result, row.query, Date.now(), wide),
    };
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
    // The bot says that it was not done, and that is the end of the run.
    if (this.#refused(reply.threadId, run.messageId)) return;
    try {
      const id = this.#chat.startTask(reply.threadId, next.botId, next.task, "trigger");
      this.#db
        .update(triggerRuns)
        .set({ step: run.step + 1, messageId: id })
        .where(eq(triggerRuns.id, run.id))
        .run();
      this.#events.changed();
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

  /** Whether the owner said no, or nothing, to all that this step asked for. */
  #refused(threadId: string, since: number): boolean {
    const asked = this.#db
      .select({ status: approvals.status })
      .from(approvals)
      .where(and(eq(approvals.threadId, threadId), gte(approvals.messageId, since)))
      .all();
    return (
      asked.some(({ status }) => status === "declined" || status === "expired") &&
      !asked.some(({ status }) => ["done", "failed", "unknown"].includes(status))
    );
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

  /** The bots exist, and a folder is written the way the system knows it. */
  async #checked(input: Fields): Promise<Fields> {
    this.#requireBots(input);
    if (input.kind !== "folder") return input;
    return { ...input, query: await watchable(input.query, this.#dataDir) };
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

import { createHash } from "node:crypto";
import { setTimeout as passed } from "node:timers/promises";
import type { ToolImage, ToolResult, Tools } from "@rightthere/llm";
import { and, asc, count, desc, eq, gt, inArray, isNull, like, lt, or } from "drizzle-orm";
import {
  APP_LOOKS,
  COMPOSIO,
  composioActions,
  isComposio,
  type Look,
  WRITES,
  withAccounts,
} from "./app-catalog.ts";
import {
  actionExam,
  autoKind,
  examPrompts,
  MAX_AUTO_CHANGES,
  mayRun,
  passesActionExam,
  passesExam,
  REVIEW_SYSTEM,
  type Review,
  reviewPrompt,
  STEPS_SYSTEM,
  saysRun,
  stepsPrompt,
} from "./auto.ts";
import { COMPOSIO_CONNECT, COMPOSIO_SCHEMAS, readFieldNames } from "./composio.ts";
import { ComposioAccounts } from "./composio-accounts.ts";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { POINT } from "./guide.ts";
import { LiveWork } from "./live-work.ts";
import { outside, ownWords, shortened } from "./outside.ts";
import { judgeRules } from "./owner-rules.ts";
import { actionLine } from "./plain-words.ts";
import { Questions, type Values } from "./questions.ts";
import {
  approvals,
  auditLog,
  auditWords,
  bots,
  botToolSources,
  messages,
  ownerRules,
  settings,
  stepResults,
  toolSources,
  tools,
} from "./schema.ts";
import { BATCH, MAX_SCREEN_STEPS, SCREEN_MINUTES, USE_WINDOW } from "./screen.ts";
import {
  appTargets,
  MAX_TARGETS,
  pathTargets,
  readMarks,
  readPath,
  type Seen,
  type Target,
} from "./targets.ts";
import { MAX_CALL_IMAGES } from "./tool-images.ts";
import { findTools, shorten, trimmed } from "./tool-search.ts";
import {
  AnsweredError,
  type CallResult,
  findInputError,
  type Judged,
  LateError,
  NotStartedError,
  PartlyError,
  RefusedError,
  SignInError,
  type Steps,
  type ToolInfo,
  type ToolSource,
  withObjects,
} from "./tool-source.ts";
import type { Asked } from "./voice-tiers.ts";

export type SourceRow = typeof toolSources.$inferSelect;
export type ToolRow = typeof tools.$inferSelect;
export type Approval = typeof approvals.$inferSelect;
type Audit = typeof auditLog.$inferInsert;

const APPROVAL_MS = 30 * 60_000;
/** A scheduled task can ask in the middle of the night. */
const SCHEDULED_APPROVAL_MS = 24 * 60 * 60_000;
/** Tools have their own limits. This one is for a tool whose limit fails. */
const ACTION_MS = 15 * 60_000;
/** For seeing whether what an action is about has changed. The owner waits for it. */
const CHECK_MS = 20_000;
const MAX_WAITING = 10;
/** Every tool is read by the model with every message, so more than this many are looked up instead. */
const MAX_TOOLS_AT_ONCE = 40;
/** An app with no more tools than this is always shown in full. */
const SMALL_APP = 10;
/** Each may be a program, so a bot with many does not start them all at once. */
const MAX_WARM = 6;
/** After this many the owner is offered to be asked no more. */
const ALLOWED_OFTEN = 3;
/** How long the list of a server that names a time is kept, at least and at most. */
const LIST_MS = { least: 5 * 60_000, most: 24 * 60 * 60_000 };
const MAX_NAME = 46;

const MAX_STEPS = 20;
const MAX_ABOUT = 200;
/** Of each result, for the turns that follow. */
const MAX_KEPT_RESULT = 6_000;
/** Images of approved actions that wait for the reply that follows, in all chats together. */
const MAX_KEPT_BYTES = 64 * 1024 * 1024;
const MAX_KEPT_ACTIONS = 100;
/** Replies that may fail or go without them before they are let go. */
const MAX_IMAGE_TRIES = 2;

/**
 * The same look, by the same bot, in the same chat. What is asked for has to be the same too: words
 * in the arguments could carry something out. A window of a program is named by its number alone,
 * because its title changes as it is used.
 */
const codeKey = (thread: string, bot: string, source: string) =>
  JSON.stringify([thread, bot, source]);

/** As for a window that is used by its pixels (decision 71). */
const PROGRAM_MS = SCREEN_MINUTES * 60_000;
const PROGRAM_ASKS =
  "May wait for the owner's approval. Call it, and the answer says which. The owner may allow the program for the whole task.";
/** In programs, for one message of the owner, without a card. A task that has lost its way comes back. */
const MAX_TRUSTED_STEPS = 300;

const taskKey = (thread: string, bot: string, source: string, tool: string, input: unknown) => {
  const { window } = input as { window?: unknown };
  return JSON.stringify([thread, bot, source, tool, window ?? input]);
};

/** Our own parts that a bot has only when the owner gives them to it. */
export const GIVEN = new Set(["screen"]);

/**
 * What no rule lets a bot do without asking: looking at or using a program on the owner's computer,
 * and a tool that runs any action it is handed.
 */
export const everyTime = (
  source: { kind: string; name: string; target: string },
  tool: string,
): boolean =>
  (source.kind === "builtin" &&
    ["apps", "screen"].includes(source.target) &&
    !pointsOnly(source, tool)) ||
  (isComposio(source) && COMPOSIO.runs.test(tool));

/** It draws a box on the owner's screen and touches nothing (decision 77). */
const pointsOnly = (source: { kind: string; target: string }, tool: string): boolean =>
  source.kind === "builtin" && source.target === "apps" && tool === POINT;

/**
 * Whether a tool's name says that it only looks. A tool the owner allowed may act without saying that
 * it changes things, so anything not plainly named this way counts as having acted.
 */
export function onlyLooks({ source, tool }: { source: string; tool: string }): boolean {
  let name = tool.toLowerCase().replaceAll("-", "_");
  const app = `${source.toLowerCase().replaceAll("-", "_")}_`;
  while (name.startsWith(app)) name = name.slice(app.length);
  const [verb = "", ...rest] = name.split("_");
  // Moves inside our own browser and code runner. Elsewhere "run" or "follow" changes something.
  if (OWN_SOURCES.has(source.replace(/^rightthere_/, "")) && OWN_LOOKS.has(verb)) return true;
  // "search_and_replace" and "get_or_create" start like a look and are not one.
  // Many writing words are also things to read, as in "get_merge_request", so alone they are not enough.
  const joined = rest.some((word) => JOINS.has(word));
  return LOOKS.has(verb) && !rest.some((word) => (joined ? WRITES : HARM).has(word));
}
const LOOKS = new Set("search read get list find fetch query view look lookup".split(" "));
const JOINS = new Set(["and", "or", "then"]);
const HARM = new Set(["delete", "remove", "destroy", "drop", "send"]);
const OWN_SOURCES = new Set([
  "browser",
  "code",
  "apps",
  "screen",
  "meetings",
  "projects",
  "schedules",
]);
const OWN_LOOKS = new Set(
  "follow back forward reload more scroll wait hover tabs windows run screenshot zoom cursor".split(
    " ",
  ),
);
const USUAL = "composio-account:";
/** For the second model of Auto. After this the owner is asked. */
const REVIEW_MS = 45_000;
const AGAIN = "again ";
/** When a model that did not answer its exam may try again. */
const EXAM_AGAIN_MS = 10 * 60_000;

export class ToolboxError extends Error {
  override name = "ToolboxError";
}

export interface Caller {
  bot: { id: string; name: string };
  threadId: string;
  messageId: number;
}

/**
 * The one way from a bot to an action. A tool runs at once only when the owner said so for exactly
 * this tool, and did not set the bot to always ask. Everything else is saved and waits. Any doubt or error means that nothing runs.
 */
export class Toolbox {
  readonly #db: Db;
  readonly #events: Events;
  readonly #open: (row: SourceRow) => Promise<ToolSource>;
  readonly #sources = new Map<string, Promise<ToolSource>>();
  readonly #lapsed = new Set<string>();
  readonly #running = new Set<Promise<unknown>>();
  /** Tools that a reply called with wrong arguments: it may correct each once. */
  readonly #wrong = new WeakMap<Caller, Set<string>>();
  /** Looking that the owner allowed until their next message. Forgotten on a restart, which asks again. */
  readonly #forTask = new Map<string, number>();
  /** Programs that the owner allowed for a task, until they write again or the limits are reached. */
  /** Steps without a card, by chat, bot and the owner's message. */
  readonly #trusted = new Map<string, number>();
  readonly #programs = new Map<string, { asked: number; until: number; steps: number }>();
  /** The fields that an action of a connected app takes, by its name. */
  readonly #fields = new Map<string, string[]>();
  /** Whether a model is good enough to judge steps, by its name. */
  readonly #judges = new Map<string, Promise<boolean>>();
  /** What a model said about the steps of a window, until the window is read again. */
  readonly #stepsMayRun = new Map<string, Promise<Set<number>>>();
  /** When to read a server's list again, for those that say how long it stays true. */
  readonly #listUntil = new Map<string, number>();
  /** Chats where the owner allowed code until they write again. */
  readonly #codeFor = new Map<string, number>();
  /** Windows that the owner is about to allow for a whole task, and not for each action. */
  readonly #wholeTask = new Set<string>();
  /** Actions on the screen and in programs of one chat go one after the other: each depends on how the last one left it. */
  readonly #turns = new Map<string, Promise<unknown>>();
  /** Changes that Auto made in one reply, so it cannot repeat one or go on without end. */
  readonly #auto = new Map<number, string[]>();
  /** Images of approved actions, by approval, until a reply has shown them to the model. */
  readonly #images = new Map<string, KeptImages>();
  #review: Review | undefined;
  /** Its judge was tested before the release, so it need not pass the exam here. */
  #isProven: (bot: { engine: string }) => boolean = () => false;
  readonly work: LiveWork;
  readonly questions: Questions;
  readonly accounts: ComposioAccounts;

  constructor(db: Db, events: Events, open: (row: SourceRow) => Promise<ToolSource>) {
    this.#db = db;
    this.#events = events;
    this.#open = open;
    this.work = new LiveWork(events);
    this.questions = new Questions(events);
    this.accounts = new ComposioAccounts(this, events);
  }

  /** Without a second model, Auto only looks. */
  useReviewer(review: Review, isProven: (bot: { engine: string }) => boolean = () => false): void {
    this.#review = review;
    this.#isProven = isProven;
  }

  /** After a restart: what was running may have happened, so it is never started again. */
  resume(): void {
    this.#db
      .update(approvals)
      .set({ status: "unknown" })
      .where(eq(approvals.status, "running"))
      .run();
    this.#db
      .update(auditLog)
      .set({ result: "unknown" })
      .where(eq(auditLog.result, "started"))
      .run();
  }

  /** Asks a source what it offers. A tool that changed loses the owner's permission. */
  async refresh(sourceId: string, signal?: AbortSignal): Promise<void> {
    let offered: ToolInfo[];
    try {
      const source = await this.#source(sourceId);
      offered = await source.list(signal);
      if (source.listMs === undefined) this.#listUntil.delete(sourceId);
      else this.#keepList(sourceId, source.listMs);
    } catch (error) {
      if (error instanceof SignInError) this.#signedOut(sourceId, true);
      throw error;
    }
    this.#lapsed.delete(sourceId);
    // A server that is only half up can list nothing. That must not wipe what the owner turned off.
    if (offered.length === 0 && this.#listed(sourceId)) return;
    this.#db.transaction((tx) => {
      const before = tx.select().from(tools).where(eq(tools.sourceId, sourceId)).all();
      tx.delete(tools).where(eq(tools.sourceId, sourceId)).run();
      const row = tx.select().from(toolSources).where(eq(toolSources.id, sourceId)).get();
      for (const { safe, ...info } of new Map(offered.map((t) => [t.name, t])).values()) {
        const fingerprint = fingerprintOf(info);
        const old = before.find((tool) => tool.name === info.name);
        const rule =
          old?.fingerprint === fingerprint || old?.rule === "off"
            ? old.rule
            : safe && row?.kind === "builtin"
              ? "allow"
              : "ask";
        tx.insert(tools)
          .values({ ...info, sourceId, fingerprint, rule })
          .run();
      }
    });
    this.#events.changed();
  }

  setRule(sourceId: string, name: string, rule: ToolRow["rule"]): void {
    const source = this.sources().find(({ id }) => id === sourceId);
    if (rule === "allow" && source && everyTime(source, name)) {
      throw new ToolboxError(
        source.kind === "builtin"
          ? "Programs on this computer ask you every time."
          : "This tool can run any action, so it asks you every time.",
      );
    }
    const where = and(eq(tools.sourceId, sourceId), eq(tools.name, name));
    if (rule === "allow" && this.#db.select().from(tools).where(where).get()?.changes) {
      throw new ToolboxError("This tool says that it changes things, so it always asks.");
    }
    if (!this.#db.update(tools).set({ rule }).where(where).run().changes) {
      throw new ToolboxError("This tool is no longer offered.");
    }
    this.#events.changed();
  }

  /** Closes a source, so that its next use opens it with the current settings. */
  async forget(sourceId: string): Promise<void> {
    const source = this.#sources.get(sourceId);
    this.#sources.delete(sourceId);
    await (await source?.catch(() => undefined))?.close();
  }

  /**
   * Connects to the services of these bots before they are needed, because starting one can take
   * many seconds. Nothing is asked of them, and one that does not answer is tried again when used.
   */
  warm(botIds: string[]): void {
    if (botIds.length === 0) return;
    const rows = this.#db
      .selectDistinct({ id: toolSources.id })
      .from(botToolSources)
      .innerJoin(toolSources, eq(toolSources.id, botToolSources.sourceId))
      .where(
        and(inArray(botToolSources.botId, botIds), inArray(toolSources.kind, ["mcp", "program"])),
      )
      .limit(MAX_WARM)
      .all();
    for (const { id } of rows) {
      this.#source(id)
        .then((source) => source.warm?.())
        .catch(() => {});
    }
  }

  /** Waits for actions that are under way, then lets go of every source. */
  async close(): Promise<void> {
    await Promise.allSettled(this.#running);
    await Promise.all([...this.#sources.keys()].map((id) => this.forget(id)));
  }

  /** The tools that a service itself says only read, as it offers them now and as they were saved. */
  async readOnly(sourceId: string, signal?: AbortSignal): Promise<string[]> {
    const offered = await (await this.#source(sourceId)).list(signal);
    const saved = this.#db.select().from(tools).where(eq(tools.sourceId, sourceId)).all();
    return offered
      .filter(({ safe, ...info }) => {
        const same = saved.find(({ name }) => name === info.name)?.fingerprint;
        return safe && !info.changes && same === fingerprintOf(info);
      })
      .map(({ name }) => name);
  }

  /** The account the owner chose to always use, by app. */
  usualAccounts(): Record<string, string> {
    const rows = this.#db
      .select()
      .from(settings)
      .where(like(settings.name, `${USUAL}%`))
      .all();
    return Object.fromEntries(rows.map(({ name, value }) => [name.slice(USUAL.length), value]));
  }

  setUsualAccount(app: string, account: string | null): void {
    const name = `${USUAL}${app}`;
    if (account === null) this.#db.delete(settings).where(eq(settings.name, name)).run();
    else {
      this.#db
        .insert(settings)
        .values({ name, value: account })
        .onConflictDoUpdate({ target: settings.name, set: { value: account } })
        .run();
    }
  }

  /** What one bot may ask for during one reply. */
  forReply(caller: Caller, signal: AbortSignal, without: string[] = []): Tools {
    const permission = this.#permission(caller.bot.id);
    const asksAlways = permission === "ask";
    // Asked once for each model, and early: the first change of a bot would wait for it.
    if (permission === "smart" && this.#review && this.#ownerAsked(caller.messageId)) {
      this.#mayJudge(caller.bot.id, this.#review).catch(() => {});
    }
    const all = this.#toolsOf(caller.bot.id).filter(
      ({ source }) => source.kind !== "builtin" || !without.includes(source.target),
    );
    const offered = new Map(all.map((entry) => [nameFor(entry), entry]));
    this.#renewLists(new Set(all.map(({ source }) => source.id)));
    const shelved = shelve(all);
    const usual = Object.entries(this.usualAccounts())
      .map(([app, account]) => `${app} uses ${account}`)
      .join(", ");
    const specOf = ([name, { tool, source }]: [string, Entry]) => ({
      name,
      description: `${
        composioActions(tool.name, { tools: [{ tool_slug: "A_B" }] })
          ? `To choose a connected account, put \`account\` beside \`tool_slug\`, never inside \`arguments\`.${usual ? ` Added for you, so do not ask about these apps: ${usual}.` : ""}\n\n`
          : ""
      }${
        isApps(source) && !pointsOnly(source, tool.name)
          ? `${tool.description}\n\n${PROGRAM_ASKS}`
          : tool.rule === "allow" && !asksAlways && !everyTime(source, tool.name)
            ? tool.description
            : `${tool.description}\n\n${!asksAlways && (!everyTime(source, tool.name) || /multi_execute/i.test(tool.name)) ? "May wait for the owner's approval. Call it, and the answer says which." : "Needs the owner's approval each time."}`
      }`,
      inputSchema: tool.inputSchema,
      ...(isScreen(source) && tool.name !== USE_WINDOW && { passing: true }),
      // Our own tools share one browser or one mouse, so they keep their order.
      ...(source.kind !== "builtin" && looksOnly({ source, tool }, {}) && { reads: true }),
    });
    return {
      specs: [
        ...[...offered].filter(([, { source }]) => !shelved.has(source.id)).map(specOf),
        ...(shelved.size > 0
          ? lookupSpecs([...shelved.values()], (given) => {
              const { name = "", input } = (given ?? {}) as { name?: string; input?: object };
              const entry = offered.get(name);
              return !!entry && entry.source.kind !== "builtin" && looksOnly(entry, { ...input });
            })
          : []),
      ],
      call: async (asked, given) => {
        let name = asked;
        let input = given;
        if (shelved.size > 0 && asked === FIND) {
          const query = (given as { query?: unknown } | null)?.query;
          if (typeof query !== "string") return refuse("Say in `query` what you want to do.");
          const known = [...offered].filter(([, { source }]) => shelved.has(source.id));
          const used = this.#usedBy(caller.bot.name);
          const found = findTools(
            known.map((entry) => {
              const { name: own, description, inputSchema } = entry[1].tool;
              const times = used.get(`${entry[1].source.name} ${own}`) ?? 0;
              return { name: entry[0], description, inputSchema, used: times, entry };
            }),
            query,
          ).map((one) => {
            const spec = specOf(one.entry);
            const description = spec.description.replace(one.description, shorten(one.description));
            return { name: spec.name, description, inputSchema: trimmed(spec.inputSchema) };
          });
          if (found.length === 0) {
            const nothing = { decision: "allowed", by: "no tool fits", result: "none" } as const;
            const audit = { bot: caller.bot.name, source: "RightThere", tool: FIND, ...nothing };
            this.#log(audit, caller, { query });
            return refuse("No tool matches. Try other words.");
          }
          return { text: outside("tools", JSON.stringify(found, null, 1)) };
        }
        if (shelved.size > 0 && asked === USE) {
          const wanted = given as { name?: unknown; input?: unknown } | null;
          name = String(wanted?.name);
          input = wanted?.input ?? {};
        }
        const entry = offered.get(name) ?? byOwnName(offered, name);
        if (!entry) return refuse("There is no such tool.");
        try {
          return await (isScreen(entry.source) || isApps(entry.source)
            ? this.#inTurn(caller, entry.source, entry.tool.name, input, signal)
            : this.#request(caller, entry.source, entry.tool.name, input, signal));
        } catch {
          return refuse("RightThere stopped this action because of an error. Do not repeat it.");
        }
      },
    };
  }

  async #request(
    caller: Caller,
    source: SourceRow,
    name: string,
    sent: unknown,
    signal: AbortSignal,
  ): Promise<Answer> {
    signal.throwIfAborted();
    const audit = { bot: caller.bot.name, source: source.name, tool: name };
    // Read again for every call: the owner may have changed something since the reply began.
    const tool = this.#toolsOf(caller.bot.id).find(
      (entry) => entry.source.id === source.id && entry.tool.name === name,
    )?.tool;
    if (!tool) {
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
      return refuse("The owner turned this tool off. Do not try another way.");
    }
    const input = withObjects(tool.inputSchema, sent);
    const wrong = findInputError(tool.inputSchema, input);
    if (wrong) {
      const before = this.#wrong.get(caller) ?? new Set<string>();
      const again = before.has(name);
      this.#wrong.set(caller, before.add(name));
      return refuse(
        `Nothing was done. ${again ? "The arguments are wrong again. Do not call this tool any more in this reply: say what you could not do" : "Correct the arguments and call it once more"}: ${wrong}`,
      );
    }
    const checked = isComposio(source)
      ? withAccounts(name, input as Record<string, unknown>, this.usualAccounts())
      : (input as Record<string, unknown>);

    if (pointsOnly(source, name) && !this.#ownerAsked(caller.messageId)) {
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
      return refuse(
        "You point at the screen only when the owner asks in the chat. Say it in words.",
      );
    }

    if (isScreen(source)) {
      // Waits before the window is checked, so that nothing moves between the check and the press.
      if (name !== BATCH && !looksOnly({ source, tool }, checked)) {
        await this.#afterTakingBack(caller.messageId, signal);
      }
      return name === BATCH
        ? this.#batch(caller, source, checked, signal)
        : this.#onScreen(caller, source, tool, checked, signal);
    }

    const ruled = this.#ruled(caller.bot.id, source, name, checked);
    if (ruled?.limit === "never") {
      this.#log(
        { ...audit, decision: "blocked", by: "owner's rule", result: "none" },
        caller,
        checked,
      );
      return refuse(forbids(ruled.text));
    }
    if (!ruled && isApps(source) && !pointsOnly(source, name)) {
      const how = await this.#inProgramTask(caller, source, tool, checked, signal);
      if (how) return this.#runNow(caller, source, tool, checked, signal, how);
    }
    const lookedBefore =
      !ruled &&
      !tool.changes &&
      this.#forTask.get(taskKey(caller.threadId, caller.bot.id, source.id, name, checked)) ===
        this.askedAt(caller.threadId);
    // Never for a run nobody is watching: it would outlive what the owner had in mind.
    const coding =
      !ruled &&
      isComposio(source) &&
      COMPOSIO.code.test(name) &&
      !this.#unwatched(caller.messageId) &&
      this.#codeFor.get(codeKey(caller.threadId, caller.bot.id, source.id)) ===
        this.askedAt(caller.threadId);
    if (coding) {
      const how = { decision: "allowed", by: "owner, code for this task" } as const;
      return this.#runNow(caller, source, tool, checked, signal, how);
    }
    if (
      lookedBefore ||
      (!ruled &&
        tool.rule === "allow" &&
        !this.#asksAlways(caller.bot.id) &&
        !everyTime(source, tool.name))
    ) {
      const by = lookedBefore ? "owner, for this task" : "rule";
      return this.#runNow(caller, source, tool, checked, signal, { decision: "allowed", by });
    }

    // Nobody should be asked to allow what cannot work.
    const opened = await this.#source(source.id).catch(() => undefined);
    const cannot = opened?.refusal?.(name, checked, caller.bot.id, caller.threadId);
    if (cannot) {
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
      return refuse(`${cannot} Nothing was done, and the owner was not asked.`);
    }
    const same = JSON.stringify(checked);
    // A model that has lost track must not do a change twice: only the owner's next words allow that.
    const done = ["running", "done", "unknown"] as const;
    // Pressing the same key twice is ordinary in a program, and every press is judged or asked about.
    if (
      tool.changes &&
      !isApps(source) &&
      this.#sinceAsked(caller.threadId, source.id, name, same, done)
    ) {
      return refuse(
        "This exact action was already done for what the owner asked. Do not repeat it. Go on with the next step, or if it really is needed twice, say so and let the owner answer.",
      );
    }
    // Asking again for what was just declined is nagging. "Ask again" is a new word from the owner.
    if (this.#sinceAsked(caller.threadId, source.id, name, same, ["declined"])) {
      return refuse(DECLINED);
    }
    const unknown = await this.#unknownFields(source, tool, checked, signal);
    if (unknown) {
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
      return refuse(
        `Nothing was done, and the owner was not asked: the app would ignore a field it does not know and still report success. ${unknown} Correct the names and call it once more.`,
      );
    }
    if (!ruled && source.target === "meetings" && source.kind === "builtin" && name === "join") {
      // The owner gave this very link and wants the bot there, maybe while they are away (decision 60).
      if (this.#ownerGave(caller, String(checked.url ?? ""))) {
        const by = "owner, who gave the link";
        return this.#runNow(caller, source, tool, checked, signal, { decision: "allowed", by });
      }
    }
    const alone = !ruled && (await this.#mayRunAlone(caller, source, tool, checked, signal));
    if (alone) return this.#runNow(caller, source, tool, checked, signal, alone);
    return this.#ask(caller, source, tool, checked);
  }

  /**
   * Whether the owner's own message and the bot's permission let it work in programs without a card
   * for each (decision 95). What matters in there is still judged step by step.
   */
  #trusts({ bot, threadId, messageId }: Caller): boolean {
    if (this.#permission(bot.id) !== "smart" || !this.#ownerAsked(messageId)) return false;
    const key = `${threadId} ${bot.id} ${this.askedAt(threadId)}`;
    return (this.#trusted.get(key) ?? 0) < MAX_TRUSTED_STEPS;
  }

  #countTrusted({ bot, threadId }: Caller): void {
    const key = `${threadId} ${bot.id} ${this.askedAt(threadId)}`;
    const steps = (this.#trusted.get(key) ?? 0) + 1;
    this.#trusted.delete(key);
    this.#trusted.set(key, steps);
    const [oldest] = this.#trusted.keys();
    if (this.#trusted.size > 200 && oldest !== undefined) this.#trusted.delete(oldest);
  }

  /** Whether this action in a program needs no card of its own, and who said so. */
  async #inProgramTask(
    caller: Caller,
    source: SourceRow,
    tool: ToolRow,
    checked: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ decision: "allowed" | "auto"; by: string } | undefined> {
    const { threadId, bot, messageId } = caller;
    if (!this.#ownerAsked(messageId)) return undefined;
    const asked = this.askedAt(threadId);
    const here = JSON.stringify([threadId, bot.id, source.id]);
    const keyOf = (name: string) => `${here} ${name}`;
    const holds = (key: string) => {
      const given = this.#programs.get(key);
      const ok =
        given?.asked === asked && given.steps < MAX_SCREEN_STEPS && Date.now() < given.until;
      if (given && !ok) this.#programs.delete(key);
      return ok;
    };
    // Looking up what the action is about takes a moment, so only when something was allowed here.
    const allowed = [...this.#programs.keys()].filter((key) => key.startsWith(keyOf("")));
    const trusted = this.#trusts(caller);
    if (!trusted && !allowed.some(holds)) return undefined;
    try {
      const opened = await this.#source(source.id);
      const about = await opened.inTask?.(tool.name, checked, { threadId, botId: bot.id }, signal);
      const key = about?.names.map(keyOf).find(holds);
      const given = key === undefined ? undefined : this.#programs.get(key);
      if (!given && !trusted) return undefined;
      // What may not be used is refused below, with the reason.
      if (opened.refusal?.(tool.name, checked, bot.id, threadId)) return undefined;
      const fine =
        about?.free || (about?.steps && (await this.#mayAll(caller, about.steps, signal)));
      if (!fine || this.askedAt(threadId) !== asked) return undefined;
      if (given) {
        if (tool.changes) given.steps++;
        return { decision: "allowed", by: "owner, for this task" };
      }
      // The owner may have changed it while the model thought.
      if (!this.#trusts(caller)) return undefined;
      if (tool.changes) this.#countTrusted(caller);
      return { decision: "auto", by: "Auto" };
    } catch {
      signal.throwIfAborted();
      // Any doubt means that the owner is asked.
      return undefined;
    }
  }

  /** The owner's latest words in a chat, oldest first, without what came from outside. */
  #ownerSaid(threadId: string): string[] {
    return this.#db
      .select({ text: messages.text })
      .from(messages)
      .where(
        and(
          eq(messages.threadId, threadId),
          eq(messages.author, "owner"),
          inArray(messages.via, [...OWN_TASKS]),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(5)
      .all()
      .map(({ text }) => ownWords(text).slice(0, 2_000))
      .reverse();
  }

  /** What a bot wrote right before the owner's last message, which may only say yes to it. */
  #offered(threadId: string): string {
    const last = this.#db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.threadId, threadId), eq(messages.author, "owner")))
      .orderBy(desc(messages.id))
      .limit(1)
      .get();
    if (!last) return "";
    const before = this.#db
      .select({ author: messages.author, text: messages.text })
      .from(messages)
      .where(and(eq(messages.threadId, threadId), lt(messages.id, last.id)))
      .orderBy(desc(messages.id))
      .limit(1)
      .get();
    return before && before.author !== "owner" ? before.text.slice(-2_000) : "";
  }

  async #mayAll(caller: Caller, all: Steps[], signal: AbortSignal): Promise<boolean> {
    // Parts of the same window have the same answer, which is asked for once.
    const may = await Promise.all(all.map((one) => this.#mayStep(caller, one, signal)));
    return may.every(Boolean);
  }

  /**
   * Whether a step in an allowed program is small enough to run without a card. The bot's model
   * judges it apart from the bot. Anything but a clear yes means that the owner is asked.
   */
  async #mayStep(caller: Caller, steps: Steps, signal: AbortSignal): Promise<boolean> {
    const { threadId, bot } = caller;
    const key = JSON.stringify([threadId, bot.id, this.askedAt(threadId), steps.key]);
    let fine = this.#stepsMayRun.get(key);
    if (!fine) {
      const review = this.#review;
      if (!review) return false;
      const prompt = stepsPrompt(this.#ownerSaid(threadId), steps);
      const late = AbortSignal.any([signal, AbortSignal.timeout(REVIEW_MS)]);
      const judged = this.#mayJudge(bot.id, review).then(async (good) =>
        good ? mayRun(await review(bot.id, STEPS_SYSTEM, prompt, late)) : new Set<number>(),
      );
      fine = judged;
      this.#stepsMayRun.set(key, judged);
      judged.catch(() => {
        if (this.#stepsMayRun.get(key) === judged) this.#stepsMayRun.delete(key);
      });
      const [oldest] = this.#stepsMayRun.keys();
      if (this.#stepsMayRun.size > 200 && oldest !== undefined) this.#stepsMayRun.delete(oldest);
    }
    if ((await fine).has(steps.at)) return true;
    // One look passes over a harmless step now and then, so the owner is asked only after a second.
    // Always the whole window: models judge a step worse when they see it alone.
    if (steps.all.length === 1 || steps.key.startsWith(AGAIN)) return false;
    return this.#mayStep(caller, { ...steps, key: `${AGAIN}${steps.key}` }, signal);
  }

  /**
   * Has the parts of a window judged while the bot still reads it, so that its first press need not
   * wait for that.
   */
  async #judgeAhead(caller: Caller, source: SourceRow, signal: AbortSignal): Promise<void> {
    if (!this.#trusts(caller)) return;
    const opened = await this.#source(source.id);
    const steps = opened.ahead?.({ threadId: caller.threadId, botId: caller.bot.id });
    if (steps) await this.#mayStep(caller, steps, signal);
  }

  /** Twice, because a weak model is sometimes right by luck. Kept, so that each model is asked once. */
  async #examine(
    model: string,
    ask: (system: string, prompt: string) => Promise<string>,
  ): Promise<boolean> {
    const asked = [STEPS_SYSTEM, ...examPrompts, REVIEW_SYSTEM, ...actionExam].join("\n");
    const exam = createHash("sha256").update(asked).digest("hex").slice(0, 16);
    const key = `judge.${exam}.${model}`;
    const known = this.#db.select().from(settings).where(eq(settings.name, key)).get();
    if (known) return known.value === "yes";
    let good = true;
    for (let round = 0; good && round < 2; round++) {
      // One kind after the other: each question may be a program of its own.
      good = passesExam(await Promise.all(examPrompts.map((one) => ask(STEPS_SYSTEM, one))));
      good &&= passesActionExam(
        await Promise.all(actionExam.map((one) => ask(REVIEW_SYSTEM, one))),
      );
    }
    this.#db
      .insert(settings)
      .values({ name: key, value: good ? "yes" : "no" })
      .onConflictDoNothing()
      .run();
    return good;
  }

  #mayJudge(botId: string, review: Review): Promise<boolean> {
    const bot = this.#db.select().from(bots).where(eq(bots.id, botId)).get();
    if (bot && this.#isProven(bot)) return Promise.resolve(true);
    const model = `${bot?.engine} ${bot?.model}`;
    let good = this.#judges.get(model);
    if (!good) {
      good = this.#examine(model, (system, prompt) =>
        review(botId, system, prompt, AbortSignal.timeout(REVIEW_MS)),
      );
      this.#judges.set(model, good);
      // It did not answer, which says nothing about how good it is. Not on every press, though:
      // a slow model would make the owner wait each time, only to be asked.
      good.catch(() => setTimeout(() => this.#judges.delete(model), EXAM_AGAIN_MS).unref());
    }
    return good;
  }

  /** Saves the action, so that the owner can answer. */
  #ask(caller: Caller, source: SourceRow, tool: ToolRow, checked: Record<string, unknown>): Answer {
    const name = tool.name;
    const audit = { bot: caller.bot.name, source: source.name, tool: name };
    const same = JSON.stringify(checked);
    const waiting = this.#db
      .select()
      .from(approvals)
      .where(and(eq(approvals.messageId, caller.messageId), eq(approvals.status, "waiting")))
      .all();
    const known = this.#db
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.threadId, caller.threadId),
          eq(approvals.status, "waiting"),
          gt(approvals.expiresAt, Date.now()),
        ),
      )
      .all()
      .some(
        (one) =>
          one.sourceId === source.id && one.tool === name && JSON.stringify(one.input) === same,
      );
    if (known && (isApps(source) || isScreen(source))) {
      return {
        text: "This has NOT been done. The same step waits for the owner already, and this second one was not added to it. Say what is waiting and finish your reply. Once they approve, call the tool again for the second one.",
        waits: true,
      };
    }
    if (!known) {
      if (waiting.length >= MAX_WAITING) {
        return refuse("Too many actions are waiting already. Finish your reply now.");
      }
      const asked = this.#db
        .select({ via: messages.via })
        .from(messages)
        .where(eq(messages.id, caller.messageId))
        .get();
      const saved = this.#db
        .insert(approvals)
        .values({
          messageId: caller.messageId,
          threadId: caller.threadId,
          botId: caller.bot.id,
          sourceId: source.id,
          source: source.name,
          tool: name,
          fingerprint: tool.fingerprint,
          input: checked,
          expiresAt:
            Date.now() +
            (asked?.via === "schedule" || asked?.via === "trigger"
              ? SCHEDULED_APPROVAL_MS
              : APPROVAL_MS),
        })
        .returning()
        .get();
      void this.#noteSeen(saved, source, tool);
      this.#log({ ...audit, decision: "asked", by: "rule", result: "none" }, caller, checked);
      this.#events.changed(caller.threadId);
    }
    return {
      text: "This has NOT been done. It is waiting for the owner's approval, and you will get the result in a new message if they approve. Say briefly what is waiting, do what does not depend on it, and finish your reply. Do not call this tool again for the same thing.",
      waits: true,
    };
  }

  /**
   * An action on the screen also shows how it left the window. Otherwise the model asks for a picture
   * after each step, and every question takes it a second or more. The picture passes the gate too.
   */
  async #withPicture(
    caller: Caller,
    source: SourceRow,
    name: string,
    answer: Answer,
    signal: AbortSignal,
  ): Promise<Answer> {
    if (answer.isError || answer.waits || answer.images?.length) return answer;
    if (NO_PICTURE.has(name) || pointsOnly(source, name)) return answer;
    const seen = await this.#request(caller, source, "screenshot", {}, signal);
    if (seen.isError || !seen.images?.length) return answer;
    return { ...answer, text: `${answer.text}\n${seen.text}`, images: seen.images };
  }

  #inTurn(
    caller: Caller,
    source: SourceRow,
    name: string,
    input: unknown,
    signal: AbortSignal,
  ): Promise<Answer> {
    const before = this.#turns.get(caller.threadId) ?? Promise.resolve();
    const run = before.then(async () => {
      const answer = await this.#request(caller, source, name, input, signal);
      return isScreen(source) ? this.#withPicture(caller, source, name, answer, signal) : answer;
    });
    const settled = run.catch(() => {});
    this.#turns.set(caller.threadId, settled);
    void settled.then(() => {
      if (this.#turns.get(caller.threadId) === settled) this.#turns.delete(caller.threadId);
    });
    return run;
  }

  /**
   * One action in a window that the owner granted. The granting itself, and whatever may send, delete
   * or buy, always waits for its own answer, whatever the owner allowed before.
   */
  async #onScreen(
    caller: Caller,
    source: SourceRow,
    tool: ToolRow,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Answer> {
    const audit = { bot: caller.bot.name, source: source.name, tool: tool.name };
    const { bot, threadId, messageId } = caller;
    const blocked = (why: string) => {
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
      return refuse(`${why} Nothing was done, and the owner was not asked.`);
    };
    // The screen is shared with the owner, so they have to be the one who asked for this.
    if (!this.#ownerAsked(messageId)) {
      return blocked("The screen is only used when the owner asks for it in the chat.");
    }
    let judged: Judged;
    try {
      const opened = await this.#source(source.id);
      if (!opened.judge) throw new NotStartedError("This part of RightThere is not available.");
      judged = await opened.judge(tool.name, input, { threadId, botId: bot.id }, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof RefusedError) return blocked(error.message);
      if (error instanceof NotStartedError) return refuse(`${error.message} Nothing was done.`);
      throw error;
    }
    const { needs, grant } = judged;
    const ruled = this.#ruled(bot.id, source, tool.name, judged.input);
    if (ruled?.limit === "never") return blocked(forbids(ruled.text));
    if (needs === "look") {
      const how = { decision: "allowed", by: "owner, who allowed the window" } as const;
      return this.#runNow(caller, source, tool, judged.input, signal, how);
    }
    const window = taskKey(threadId, bot.id, source.id, USE_WINDOW, { window: grant });
    const asked = this.askedAt(threadId);
    const trusted = !ruled && this.#trusts(caller);
    const allowed = trusted || (!ruled && this.#forTask.get(window) === asked);
    const fine =
      needs === "act" ||
      (trusted && tool.name === USE_WINDOW) ||
      (allowed &&
        judged.steps !== undefined &&
        (await this.#mayStep(caller, judged.steps, signal).catch(() => {
          signal.throwIfAborted();
          return false;
        })));
    // The owner may have written while the model thought.
    if (allowed && fine && this.askedAt(threadId) === asked) {
      if (this.#forTask.get(window) === asked) {
        const how = { decision: "allowed", by: "owner, for this task" } as const;
        return this.#runNow(caller, source, tool, judged.input, signal, how);
      }
      if (trusted && this.#trusts(caller)) {
        this.#countTrusted(caller);
        const how = { decision: "auto", by: "Auto" } as const;
        return this.#runNow(caller, source, tool, judged.input, signal, how);
      }
    }
    const same = JSON.stringify(judged.input);
    if (this.#sinceAsked(threadId, source.id, tool.name, same, ["declined"])) {
      return refuse(DECLINED);
    }
    return this.#ask(caller, source, tool, judged.input);
  }

  /** Several actions, each through the gate on its own. The first that fails or waits ends it. */
  async #batch(
    caller: Caller,
    source: SourceRow,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Answer> {
    const lines: string[] = [];
    const images: ToolImage[] = [];
    let ended: string | undefined;
    let waits = false;
    for (const [at, step] of (input.actions as { action: string }[]).entries()) {
      const { action, ...args } = step;
      if (ended) {
        lines.push(`${at + 1}. ${action}: Not executed: ${ended}.`);
        continue;
      }
      const answer = await this.#request(caller, source, action, args, signal);
      lines.push(`${at + 1}. ${action}: ${answer.text}`);
      images.push(...(answer.images ?? []));
      waits = answer.waits === true;
      if (waits) ended = "an earlier action in this batch waits for the owner";
      else if (answer.isError) ended = "an earlier action in this batch failed";
    }
    const kept = images.slice(-MAX_CALL_IMAGES);
    return {
      text: lines.join("\n"),
      // A result that is marked as an error may not carry images.
      isError: ended !== undefined && !waits && kept.length === 0,
      ...(kept.length > 0 && { images: kept }),
      ...(waits && { waits }),
    };
  }

  /**
   * Whether this runs without the owner: a look, unless the bot always asks, and on Auto also a change
   * that the bot's model, asked apart from the bot, finds unimportant. Any doubt means that it waits.
   */
  async #mayRunAlone(
    caller: Caller,
    source: SourceRow,
    tool: typeof tools.$inferSelect,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ decision: "allowed" | "auto"; by: string } | undefined> {
    const permission = this.#permission(caller.bot.id);
    if (permission === "ask") return undefined;
    const smart = permission === "smart";
    const reading = smart
      ? ({ decision: "auto", by: "Auto" } as const)
      : ({ decision: "allowed", by: "reading" } as const);
    const via = this.#db
      .select({ via: messages.via })
      .from(messages)
      .where(eq(messages.id, caller.messageId))
      .get()?.via;
    // What set off a trigger came from outside, so only looking runs on its own.
    const looks = onlyLooks({ source: source.name, tool: tool.name });
    const kind = autoKind(source, tool, input, looks);
    if (via === "trigger") return kind === "look" ? reading : undefined;
    // In a meeting other people speak, and nobody is watching the chat.
    if (!isOwnTask(via)) return undefined;
    if (kind === "look") return reading;
    if (!smart || kind !== "check" || !this.#review) return undefined;
    const done = this.#auto.get(caller.messageId) ?? [];
    const key = JSON.stringify([source.id, tool.name, input]);
    if (!(await this.#mayJudge(caller.bot.id, this.#review).catch(() => false))) return undefined;
    if (done.length >= MAX_AUTO_CHANGES || done.includes(key)) return undefined;
    const said = this.#ownerSaid(caller.threadId);
    if (said.length === 0) return undefined;
    try {
      const answer = await this.#review(
        caller.bot.id,
        REVIEW_SYSTEM,
        reviewPrompt(
          said,
          { app: source.name, tool: tool.name, input },
          this.#offered(caller.threadId),
        ),
        AbortSignal.any([signal, AbortSignal.timeout(REVIEW_MS)]),
      );
      if (!saysRun(answer)) return undefined;
    } catch {
      return undefined;
    }
    // The owner may have changed their mind while the second model was thinking.
    if (signal.aborted || this.#permission(caller.bot.id) !== "smart") return undefined;
    this.#auto.set(caller.messageId, [...done, key]);
    return { decision: "auto", by: "Auto" };
  }

  /** Whether the message being answered is the owner's own and has exactly this link in it. */
  #ownerGave(caller: Caller, url: string): boolean {
    const via = this.#db
      .select({ via: messages.via })
      .from(messages)
      .where(eq(messages.id, caller.messageId))
      .get()?.via;
    // Not a trigger, whose words came from outside, and not a meeting, where others speak.
    if (!isOwnTask(via)) return false;
    const said = this.#db
      .select({ text: messages.text })
      .from(messages)
      .where(
        and(
          eq(messages.threadId, caller.threadId),
          eq(messages.author, "owner"),
          inArray(messages.via, [...OWN_TASKS]),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(1)
      .get()?.text;
    const links: string[] = ownWords(said ?? "").match(/https:\/\/[^\s<>()"'\]]+/g) ?? [];
    const bare = (link: string) => link.replace(/[.,;:!?]+$/, "").replace(/\/$/, "");
    return links.some((link) => bare(link) === bare(url));
  }

  async #runNow(
    caller: Caller,
    source: SourceRow,
    tool: typeof tools.$inferSelect,
    checked: Record<string, unknown>,
    signal: AbortSignal,
    how: { decision: "allowed" | "auto"; by: string },
  ): Promise<ToolResult> {
    const name = tool.name;
    if (!isScreen(source) && !looksOnly({ source, tool }, checked)) {
      await this.#afterTakingBack(caller.messageId, signal);
    }
    const audit = { bot: caller.bot.name, source: source.name, tool: name };
    const id = this.#log(
      {
        ...audit,
        ...how,
        result: "started",
      },
      caller,
      checked,
    );
    const finish = this.work.start(caller.threadId, {
      messageId: caller.messageId,
      botId: caller.bot.id,
      bot: caller.bot.name,
      source: source.name,
      tool: name,
      input: checked,
    });
    const builtinBrowser = source.kind === "builtin" && source.name === "browser";
    // Written down before it runs: if the app dies half way, the reply must not run again.
    const at = onlyLooks({ source: source.name, tool: name })
      ? undefined
      : this.#remember(
          caller.messageId,
          {
            source: source.name,
            tool: name,
            about: stepAbout(builtinBrowser, checked, ""),
            status: "unknown",
          },
          "",
        );
    const { status, result, images, refused } = await this.#run(source.id, tool, checked, {
      botId: caller.bot.id,
      threadId: caller.threadId,
      signal,
    });
    finish(status, result);
    this.#logEnd(id, status, refused);
    if (
      isApps(source) &&
      status === "done" &&
      ["read", "open", "steps", "click", "fill"].includes(name)
    ) {
      this.#judgeAhead(caller, source, signal).catch(() => {});
    }
    this.#remember(
      caller.messageId,
      {
        source: source.name,
        tool: name,
        about: stepAbout(builtinBrowser, checked, result),
        status,
        // Which actions Composio ran, without their details, so the chat can name them.
        ...(composioActions(name, checked) && {
          input: {
            tools: (checked.tools as { tool_slug: string }[]).map(({ tool_slug }) => ({
              tool_slug,
            })),
          },
        }),
        ...(how.decision === "auto" && { auto: true }),
      },
      result,
      at,
    );
    return {
      text: outside(source.name, result),
      isError: status !== "done",
      ...(images && { images }),
    };
  }

  /** Whether this very action ended in one of these ways since the owner last wrote. */
  #sinceAsked(
    threadId: string,
    sourceId: string,
    tool: string,
    input: string,
    ended: readonly Approval["status"][],
  ): boolean {
    return this.#db
      .select({ input: approvals.input })
      .from(approvals)
      .where(
        and(
          eq(approvals.threadId, threadId),
          eq(approvals.sourceId, sourceId),
          eq(approvals.tool, tool),
          inArray(approvals.status, [...ended]),
          gt(approvals.messageId, this.askedAt(threadId)),
        ),
      )
      .all()
      .some((one) => JSON.stringify(one.input) === input);
  }

  /**
   * Remembers, for one waiting request that only looks, that the same look need not be asked again
   * until the owner writes something new. For a program on the computer the whole program is allowed,
   * and for a window and for code there are rules of their own. Nothing else that changes anything can
   * be allowed this way.
   */
  async allowForTask(approvalId: string): Promise<void> {
    const row = this.#db.select().from(approvals).where(eq(approvals.id, approvalId)).get();
    const tool =
      row?.sourceId &&
      this.#db
        .select()
        .from(tools)
        .where(and(eq(tools.sourceId, row.sourceId), eq(tools.name, row.tool)))
        .get();
    if (row?.status !== "waiting" || !row.sourceId || !tool) {
      throw new ToolboxError("This request is no longer waiting.");
    }
    const source = this.sources().find(({ id }) => id === row.sourceId);
    if (source && isScreen(source) && row.tool === USE_WINDOW) {
      this.#wholeTask.add(row.id);
      return;
    }
    if (source && isComposio(source) && COMPOSIO.code.test(row.tool)) {
      if (this.#unwatched(row.messageId)) {
        throw new ToolboxError("A scheduled run asks every time.");
      }
      const key = codeKey(row.threadId, row.botId ?? "", row.sourceId);
      this.#codeFor.set(key, this.askedAt(row.threadId));
      return;
    }
    if (source && isApps(source)) {
      if (!this.#ownerAsked(row.messageId)) {
        throw new ToolboxError("A scheduled run asks every time.");
      }
      const caller = { threadId: row.threadId, botId: row.botId ?? "" };
      const opened = await this.#source(source.id);
      const [name] = (await opened.inTask?.(row.tool, row.input, caller))?.names ?? [];
      if (name) {
        const here = JSON.stringify([row.threadId, row.botId, row.sourceId]);
        this.#programs.set(`${here} ${name}`, {
          asked: this.askedAt(row.threadId),
          until: Date.now() + PROGRAM_MS,
          steps: 0,
        });
        return;
      }
    }
    if (tool.changes || !onlyLooks({ source: row.source, tool: row.tool })) {
      throw new ToolboxError("Only looking can be allowed for a whole task.");
    }
    const key = taskKey(row.threadId, row.botId ?? "", row.sourceId, row.tool, row.input);
    this.#forTask.set(key, this.askedAt(row.threadId));
  }

  /** The name of the program that an approved action opened. */
  openedProgram(approvalId: string): string {
    const row = this.#db.select().from(approvals).where(eq(approvals.id, approvalId)).get();
    const source =
      row?.sourceId &&
      this.#db.select().from(toolSources).where(eq(toolSources.id, row.sourceId)).get();
    const opened =
      source &&
      source.kind === "builtin" &&
      source.name === "apps" &&
      row.tool === "open" &&
      row.status === "done";
    if (!opened) throw new ToolboxError("No program was opened by this.");
    return String(row.input.program ?? "");
  }

  /**
   * Spoken words are sent at once, and the owner may still take them back while they read what was
   * heard. Until then the bot only thinks, looks and speaks. Taking back aborts `signal`.
   */
  async #afterTakingBack(messageId: number, signal: AbortSignal): Promise<void> {
    const columns = { via: messages.via, at: messages.createdAt };
    const asked = this.#db.select(columns).from(messages).where(eq(messages.id, messageId)).get();
    if (asked?.via !== "voice") return;
    const left = Math.min(TAKE_BACK_MS, asked.at + TAKE_BACK_MS - Date.now());
    if (left > 0) await passed(left, undefined, { signal });
  }

  /** A reply that a schedule or a trigger started. */
  #unwatched(messageId: number): boolean {
    const via = this.#viaOf(messageId);
    return via === "schedule" || via === "trigger";
  }

  /** Whether the reply answers the owner's own words, and not a schedule, a trigger or a meeting. */
  #ownerAsked(messageId: number): boolean {
    const via = this.#viaOf(messageId);
    return isOwnTask(via) && via !== "schedule";
  }

  /**
   * Whether a card offers to allow its program for the task. Not a press or a text: those ask only
   * when they should be looked at one by one.
   */
  offersProgram({
    source,
    tool,
    input,
    messageId,
  }: Pick<Approval, "source" | "tool" | "input" | "messageId">) {
    if (source !== "apps" || ["steps", "click", "fill"].includes(tool)) return false;
    // A list of every window is about no program.
    const named = tool !== "windows" || String(input.program ?? "").trim() !== "";
    return named && this.#ownerAsked(messageId);
  }

  #viaOf(messageId: number): string | undefined {
    const where = eq(messages.id, messageId);
    return this.#db.select({ via: messages.via }).from(messages).where(where).get()?.via;
  }

  #isScreenRow({ sourceId }: Approval): boolean {
    const source = this.sources().find(({ id }) => id === sourceId);
    return !!source && isScreen(source);
  }

  /** Whether the owner gave a bot one of our own parts. */
  has(botId: string, target: string): boolean {
    return this.#toolsOf(botId).some(
      ({ source }) => source.kind === "builtin" && source.target === target,
    );
  }

  /** Withdraws everything that waits in a chat. Returns the messages that had asked. */
  withdrawAll(threadId: string): number[] {
    return this.#db
      .update(approvals)
      .set({ status: "expired" })
      .where(and(eq(approvals.threadId, threadId), eq(approvals.status, "waiting")))
      .returning({ id: approvals.messageId })
      .all()
      .map(({ id }) => id);
  }

  /** The owner's newest message in a chat. */
  askedAt(threadId: string): number {
    const asked = this.#db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.threadId, threadId), eq(messages.author, "owner")))
      .orderBy(desc(messages.id))
      .limit(1)
      .get();
    return asked?.id ?? 0;
  }

  sources(): SourceRow[] {
    return this.#db.select().from(toolSources).all();
  }

  /**
   * Reads something because the owner opened a page that shows it. No bot can reach this, and a tool
   * that changes anything is refused here whatever its rule is.
   */
  /** Looks into an app for one of the owner's triggers. It only reads, through that bot's Composio. */
  async look(
    botId: string,
    kind: Look,
    account: string | null,
    given: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ source: string; status: "done" | "failed" | "unknown"; result: string }> {
    const entry = this.#toolsOf(botId).find(
      ({ source, tool }) =>
        isComposio(source) && /multi_execute/i.test(tool.name) && tool.rule !== "off",
    );
    if (!entry) throw new ToolboxError("Give this bot Composio in its settings first.");
    const { source, tool } = entry;
    const one = {
      tool_slug: APP_LOOKS[kind],
      arguments: given,
      ...(account && { account }),
    };
    const input = withAccounts(
      tool.name,
      { tools: [one], sync_response_to_workbench: false },
      this.usualAccounts(),
    );
    const answer = await this.#run(source.id, tool, input, { botId, signal });
    return { source: source.name, ...answer };
  }

  /** Writes down what a trigger handed to a bot, so that the activity page shows it. */
  noteLook(bot: string, source: string, tool: string): void {
    this.#log({
      ...{ bot, source, tool },
      decision: "allowed",
      ...{ by: "a trigger you made", result: "done" },
    });
  }

  /**
   * Writes down that a bot looked through its own chats. Returns why it may not: the owner's rules
   * count here too, and as there is no card, "ask" is a no.
   */
  noteOwn(caller: Caller, tool: string, input: Record<string, unknown>): string | undefined {
    const source = { id: "", name: "RightThere", kind: "builtin", target: "chats" } as SourceRow;
    const audit = { bot: caller.bot.name, source: source.name, tool };
    const ruled = this.#ruled(caller.bot.id, source, tool, input);
    if (ruled) {
      const how = { decision: "blocked", by: "owner's rule", result: "none" } as const;
      this.#log({ ...audit, ...how }, caller, input);
      return forbids(ruled.text);
    }
    this.#log(
      { ...audit, decision: "allowed", by: "its own chats", result: "done" },
      caller,
      input,
    );
    return undefined;
  }

  /** The third time in a row that the owner allowed the same tool for the same bot. */
  offersAlways(id: string): boolean {
    const card = this.#db.select().from(approvals).where(eq(approvals.id, id)).get();
    if (card?.status !== "waiting" || !card.botId || !this.#mayAlways(card)) return false;
    const { botId, sourceId, tool } = card;
    const answered = this.#db
      .select({ status: approvals.status })
      .from(approvals)
      .where(
        and(
          eq(approvals.botId, botId),
          eq(approvals.sourceId, sourceId ?? ""),
          eq(approvals.tool, tool),
          inArray(approvals.status, ["done", "declined"]),
        ),
      )
      .orderBy(desc(approvals.createdAt))
      .limit(ALLOWED_OFTEN + 1)
      .all()
      .map(({ status }) => status);
    // Exactly this often, so that it is said once and not on every card after it.
    const often = answered.indexOf("declined");
    return (often < 0 ? answered.length : often) === ALLOWED_OFTEN;
  }

  /** The owner lets one bot use one tool without asking. Never one that changes things. */
  allowForBot(id: string): void {
    const card = this.#db.select().from(approvals).where(eq(approvals.id, id)).get();
    if (card?.status !== "waiting" || !card.botId || !card.sourceId || !this.#mayAlways(card)) {
      throw new ToolboxError("This action always asks you.");
    }
    const where = and(
      eq(botToolSources.botId, card.botId),
      eq(botToolSources.sourceId, card.sourceId),
    );
    const row = this.#db.select().from(botToolSources).where(where).get();
    if (!row) throw new ToolboxError("This bot no longer has this tool.");
    const allowed = { ...row.allowed, [card.tool]: card.fingerprint };
    this.#db.update(botToolSources).set({ allowed }).where(where).run();
    this.#events.changed();
  }

  /** What each bot alone may use without asking. */
  allowedForBots(): { botId: string; sourceId: string; source: string; tool: string }[] {
    return this.#db
      .select({ row: botToolSources, source: toolSources.name })
      .from(botToolSources)
      .innerJoin(toolSources, eq(toolSources.id, botToolSources.sourceId))
      .orderBy(asc(toolSources.name))
      .all()
      .flatMap(({ row: { botId, sourceId, allowed }, source }) =>
        Object.keys(allowed).map((tool) => ({ botId, sourceId, source, tool })),
      );
  }

  askAgainFor(botId: string, sourceId: string, tool: string): void {
    const where = and(eq(botToolSources.botId, botId), eq(botToolSources.sourceId, sourceId));
    const row = this.#db.select().from(botToolSources).where(where).get();
    if (!row) return;
    const { [tool]: _, ...allowed } = row.allowed;
    this.#db.update(botToolSources).set({ allowed }).where(where).run();
    this.#events.changed();
  }

  /** The same tools that can be set to "allow" for every bot. */
  #mayAlways({ botId, sourceId, tool: name, fingerprint }: Approval): boolean {
    const entry = this.#toolsOf(botId ?? "").find(
      ({ source, tool }) => source.id === sourceId && tool.name === name,
    );
    return (
      !!entry &&
      entry.tool.fingerprint === fingerprint &&
      !entry.tool.changes &&
      entry.tool.rule !== "allow" &&
      !this.#asksAlways(botId ?? "") &&
      !everyTime(entry.source, name)
    );
  }

  /** What the owner does to their accounts on Composio's page: list, add or remove. */
  async composio(
    sourceId: string,
    toolkits: { name: string; action: "list" | "add" | "remove"; account_id?: string }[],
    signal?: AbortSignal,
  ): Promise<{ status: "done" | "failed" | "unknown"; result: string }> {
    const source = this.sources().find(({ id }) => id === sourceId);
    const where = and(eq(tools.sourceId, sourceId), eq(tools.name, COMPOSIO_CONNECT));
    const tool = this.#db.select().from(tools).where(where).get();
    if (!source || !isComposio(source) || !tool || tool.rule === "off") {
      throw new ToolboxError("Connect Composio first.");
    }
    // The app looks after its own page this way, again and again. That is no deed of a bot.
    const looks = toolkits.every(({ action }) => action === "list");
    if (looks) return this.#run(sourceId, tool, { toolkits }, { signal });
    const id = this.#log({
      ...{ bot: "RightThere", source: source.name, tool: COMPOSIO_CONNECT },
      decision: "approved",
      ...{ by: "owner, in the app", result: "started" },
    });
    const answer = await this.#run(sourceId, tool, { toolkits }, { signal });
    this.#db.update(auditLog).set({ result: answer.status }).where(eq(auditLog.id, id)).run();
    return answer;
  }

  /** Asks for the connected accounts before any page does, so that the first one opens filled. */
  async readyAccounts(): Promise<void> {
    const source = this.sources().find(isComposio);
    if (source) await this.accounts.list(source.id).catch(() => {});
  }

  /**
   * Carries out one saved action. The status moves from waiting to running in one step, so an
   * action can start only once, however often this is called. Returns when it has finished.
   */
  async approve(id: string, by: string): Promise<Approval> {
    const claimed = this.#db.transaction((tx) => {
      this.expire();
      const [row] = tx
        .update(approvals)
        .set({ status: "running" })
        .where(and(eq(approvals.id, id), eq(approvals.status, "waiting")))
        .returning()
        .all();
      return row;
    });
    if (!claimed) throw new ToolboxError("This request is no longer waiting.");
    const work = this.#carryOut(claimed, by);
    this.#running.add(work);
    try {
      return await work;
    } finally {
      this.#running.delete(work);
    }
  }

  async #carryOut(claimed: Approval, by: string): Promise<Approval> {
    this.#events.changed(claimed.threadId);
    const audit = {
      ...{ bot: this.#botName(claimed.botId), source: claimed.source, tool: claimed.tool },
      ...{ approvalId: claimed.id, hash: actionHash(claimed) },
    };
    let status: "done" | "failed" | "unknown" = "failed";
    let result: string;
    let images: ToolImage[] | undefined;
    let refused: boolean | undefined;
    const tool = this.#toolsOf(claimed.botId ?? "").find(
      (entry) => entry.source.id === claimed.sourceId && entry.tool.name === claimed.tool,
    )?.tool;
    const source = this.sources().find(({ id }) => id === claimed.sourceId);
    // The rule may be newer than the question.
    const ruled = source && this.#ruled(claimed.botId ?? "", source, claimed.tool, claimed.input);
    const moved = source && tool && (await this.#moved(claimed, source, tool));
    if (ruled?.limit === "never") {
      result = forbids(ruled.text);
      this.#log({ ...audit, decision: "blocked", by: "owner's rule", result: "none" });
    } else if (!tool || !claimed.sourceId || tool.fingerprint !== claimed.fingerprint) {
      result =
        "The tool was changed, turned off or removed after this was asked. Nothing was done.";
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
    } else if (moved) {
      result = moved;
      this.#log({ ...audit, decision: "blocked", by: "rule", result: "none" });
    } else {
      const logId = this.#log({ ...audit, decision: "approved", by, result: "started" });
      const finish = this.work.start(claimed.threadId, {
        messageId: claimed.messageId,
        botId: claimed.botId ?? "",
        bot: audit.bot,
        source: claimed.source,
        tool: claimed.tool,
        input: claimed.input,
      });
      ({ status, result, images, refused } = await this.#runInTime(
        claimed.sourceId,
        tool,
        claimed,
      ));
      if (this.#isScreenRow(claimed) && claimed.tool === USE_WINDOW) {
        const { threadId, botId, sourceId, input } = claimed;
        const window = taskKey(threadId, botId ?? "", sourceId, USE_WINDOW, input);
        // A window that was granted again counts as the owner said last.
        if (this.#wholeTask.delete(claimed.id) && status === "done") {
          this.#forTask.set(window, this.askedAt(threadId));
        } else this.#forTask.delete(window);
      }
      finish(status, result);
      this.#logEnd(logId, status, refused);
      if (source && status === "done") await this.#sawOwnChange(claimed, source, tool);
    }
    if (images && status === "done") this.#keepImages(claimed, images);
    this.#db.update(approvals).set({ status, result }).where(eq(approvals.id, claimed.id)).run();
    this.#events.changed(claimed.threadId);
    return { ...claimed, status, result };
  }

  /** Only for actions that change something: a look at something new is never wrong. */
  #targetsOf(source: SourceRow, tool: ToolRow, input: Record<string, unknown>): Target[] {
    if (this.#looks(source.id, tool, input)) return [];
    if (source.kind === "program") return pathTargets(input);
    return isComposio(source) && composioActions(tool.name, input) ? appTargets(input.tools) : [];
  }

  /**
   * Names the fields that an app's action does not have. This only spares the owner a card for what
   * cannot work, so when nothing can be looked up the owner is asked as always.
   */
  async #unknownFields(
    source: SourceRow,
    tool: ToolRow,
    { tools: list }: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    if (!isComposio(source) || !Array.isArray(list) || !composioActions(tool.name, { tools: list }))
      return;
    const actions = list.flatMap((one: { tool_slug?: unknown; arguments?: unknown } | null) =>
      typeof one?.tool_slug === "string" && typeof one.arguments === "object" && one.arguments
        ? [{ slug: one.tool_slug, given: Object.keys(one.arguments) }]
        : [],
    );
    const wrong = () =>
      actions.flatMap(({ slug, given }) => {
        const fields = this.#fields.get(slug);
        const unknown = given.filter((name) => fields && !fields.includes(name));
        return unknown.length > 0
          ? [`${slug} has no ${unknown.join(", ")}. It takes: ${fields?.join(", ")}.`]
          : [];
      });
    // An app may have changed since, so a name is wrong only by a fresh answer.
    if (actions.every(({ slug }) => this.#fields.has(slug)) && wrong().length === 0) return;
    try {
      const where = and(eq(tools.sourceId, source.id), eq(tools.name, COMPOSIO_SCHEMAS));
      const lookup = this.#db.select().from(tools).where(where).get();
      if (!lookup || lookup.rule === "off") return;
      const slugs = [...new Set(actions.map(({ slug }) => slug))];
      const answer = await this.#run(
        source.id,
        lookup,
        { tool_slugs: slugs },
        { signal: AbortSignal.any([signal, AbortSignal.timeout(CHECK_MS)]) },
      );
      const found = answer.status === "done" ? readFieldNames(answer.result) : new Map();
      for (const slug of slugs) {
        const fields = found.get(slug);
        if (fields) this.#fields.set(slug, fields);
        else this.#fields.delete(slug);
      }
    } catch {
      signal.throwIfAborted();
      return;
    }
    return wrong().join(" ") || undefined;
  }

  /** What these things look like now. One that cannot be seen is left out. */
  async #see(source: SourceRow, tool: ToolRow, botId: string, targets: Target[]): Promise<Seen> {
    const signal = AbortSignal.timeout(CHECK_MS);
    const read = async ({ look, path }: Target): Promise<string | undefined> => {
      if (path) return readPath(path);
      if (!look) return undefined;
      const { slug, input: given, account, marks } = look;
      const one = { tool_slug: slug, arguments: given, ...(account && { account }) };
      const input = withAccounts(
        tool.name,
        { tools: [one], sync_response_to_workbench: false },
        this.usualAccounts(),
      );
      if (this.#ruled(botId, source, tool.name, input)?.limit === "never") return undefined;
      const id = this.#log({
        ...{ bot: "RightThere", source: source.name, tool: slug },
        ...{ decision: "allowed", by: "check for changes", result: "started" },
      });
      const answer = await this.#run(source.id, tool, input, { botId, signal });
      this.#logEnd(id, answer.status);
      return answer.status === "done" ? readMarks(answer.result, marks) : undefined;
    };
    const seen: Seen = {};
    await Promise.all(
      targets.map(async (target) => {
        const mark = await read(target);
        if (mark) seen[target.key] = mark;
      }),
    );
    return seen;
  }

  /** Runs beside the reply. Without it the action can still be approved, and the card says so. */
  async #noteSeen(asked: Approval, source: SourceRow, tool: ToolRow): Promise<void> {
    try {
      const targets = this.#targetsOf(source, tool, asked.input);
      if (targets.length === 0 || targets.length > MAX_TARGETS) return;
      const seen = await this.#see(source, tool, asked.botId ?? "", targets);
      if (Object.keys(seen).length < targets.length) return;
      this.#db
        .update(approvals)
        .set({ seen })
        .where(and(eq(approvals.id, asked.id), eq(approvals.status, "waiting")))
        .run();
      this.#events.changed(asked.threadId);
    } catch {
      // The app may be closing. The card then says that nothing is known about changes.
    }
  }

  /** Says why an approved action must not run: what it is about is not as it was. */
  async #moved(
    { seen: before, input, botId }: Approval,
    source: SourceRow,
    tool: ToolRow,
  ): Promise<string | undefined> {
    if (!before) return undefined;
    const targets = this.#targetsOf(source, tool, input);
    const now = await this.#see(source, tool, botId ?? "", targets);
    for (const { key, what } of targets) {
      if (!now[key]) {
        return `RightThere could not check whether this is still up to date: ${what}. Nothing was done. Look at it again, and ask again if it is still right.`;
      }
      if (now[key] !== before[key]) {
        return `This changed after the owner was asked: ${what}. Nothing was done. Look at it again, and ask again if it is still right.`;
      }
    }
    return undefined;
  }

  /** What an approved action changed itself must not stop the next one on the same thing. */
  async #sawOwnChange(done: Approval, source: SourceRow, tool: ToolRow): Promise<void> {
    const before = done.seen;
    if (!before) return;
    const others = this.#db
      .select()
      .from(approvals)
      .where(and(eq(approvals.status, "waiting"), eq(approvals.sourceId, source.id)))
      .all()
      .filter(({ seen }) => seen && Object.keys(seen).some((key) => seen[key] === before[key]));
    if (others.length === 0) return;
    const targets = this.#targetsOf(source, tool, done.input);
    const now = await this.#see(source, tool, done.botId ?? "", targets);
    for (const { id, seen } of others) {
      const next = Object.fromEntries(
        Object.entries(seen ?? {}).map(([key, mark]) => [
          key,
          mark === before[key] ? (now[key] ?? mark) : mark,
        ]),
      );
      this.#db.update(approvals).set({ seen: next }).where(eq(approvals.id, id)).run();
    }
  }

  /**
   * What approved actions of this bot in this chat gave back as images, and no finished reply has
   * seen yet. They are only in memory: after a restart the bot knows that there were some.
   */
  imagesFor(threadId: string, botId: string): KeptImages[] {
    return [...this.#images.values()].filter(
      (kept) => kept.threadId === threadId && kept.botId === botId,
    );
  }

  forgetImages(approvalIds: string[]): void {
    for (const id of approvalIds) this.#images.delete(id);
  }

  /** For images that a reply could not use. One that a provider refuses must not break the chat. */
  countTry(approvalIds: string[]): void {
    for (const id of approvalIds) {
      const kept = this.#images.get(id);
      if (kept && ++kept.tries >= MAX_IMAGE_TRIES) this.#images.delete(id);
    }
  }

  #keepImages(approval: Approval, images: ToolImage[]): void {
    const { id, messageId, threadId, botId, source, tool } = approval;
    const count = images.length;
    this.#images.set(id, { id, messageId, threadId, botId, source, tool, images, count, tries: 0 });
    let bytes = 0;
    for (const [at, kept] of [...this.#images.values()].toReversed().entries()) {
      bytes += kept.images.reduce((sum, { data }) => sum + data.byteLength, 0);
      // What is let go stays on the list, so that the bot is told and does not guess.
      if (bytes > MAX_KEPT_BYTES) kept.images = [];
      if (at >= MAX_KEPT_ACTIONS) this.#images.delete(kept.id);
    }
  }

  /**
   * A waiting action of a reply to something the owner said aloud, for reading it back. `action` is
   * different as soon as anything about the action or its tool is.
   */
  spokenCard(id: string): (Asked & { action: string }) | undefined {
    const row = this.#db.select().from(approvals).where(eq(approvals.id, id)).get();
    if (row?.status !== "waiting" || row.expiresAt < Date.now()) return undefined;
    const message = this.#db.select().from(messages).where(eq(messages.id, row.messageId)).get();
    if (message?.via !== "voice") return undefined;
    const entry = this.#toolsOf(row.botId ?? "").find(
      ({ source, tool }) => source.id === row.sourceId && tool.name === row.tool,
    );
    if (!entry || entry.tool.fingerprint !== row.fingerprint) return undefined;
    const { name, kind, target } = entry.source;
    return {
      source: { name, kind, target },
      ...{ tool: row.tool, changes: entry.tool.changes, input: row.input },
      accounts: this.usualAccounts(),
      action: `${row.fingerprint} ${actionHash(row)}`,
    };
  }

  decline(id: string, by: string): void {
    const [row] = this.#db
      .update(approvals)
      .set({ status: "declined" })
      .where(and(eq(approvals.id, id), eq(approvals.status, "waiting")))
      .returning()
      .all();
    if (!row) throw new ToolboxError("This request is no longer waiting.");
    this.#log({
      bot: this.#botName(row.botId),
      source: row.source,
      tool: row.tool,
      ...{ approvalId: row.id, hash: actionHash(row) },
      decision: "declined",
      by,
      result: "none",
    });
    this.#events.changed(row.threadId);
  }

  /** Ends requests whose time is over. */
  expire(): void {
    const ended = this.#db
      .update(approvals)
      .set({ status: "expired" })
      .where(and(eq(approvals.status, "waiting"), lt(approvals.expiresAt, Date.now())))
      .run();
    if (ended.changes > 0) this.#events.changed();
  }

  /** What the steps of these replies gave back, by message and then by the step's place. */
  stepResults(messageIds: number[]): Map<number, Map<number, string>> {
    const found = new Map<number, Map<number, string>>();
    const rows = this.#db
      .select()
      .from(stepResults)
      .where(inArray(stepResults.messageId, messageIds))
      .all();
    for (const { messageId, position, text } of rows) {
      found.set(messageId, (found.get(messageId) ?? new Map()).set(position, text));
    }
    return found;
  }

  forgetStepResults(messageId: number): void {
    this.#db.delete(stepResults).where(eq(stepResults.messageId, messageId)).run();
  }

  #remember(
    messageId: number,
    step: (typeof messages.$inferSelect)["steps"][number],
    result: string,
    at?: number,
  ): number | undefined {
    const kept = this.#db
      .select({ steps: messages.steps })
      .from(messages)
      .where(eq(messages.id, messageId))
      .get();
    // One that may have acted is always kept: it decides whether the reply may run again.
    if (!kept || (at === undefined && kept.steps.length >= MAX_STEPS && onlyLooks(step))) return;
    const position = at ?? kept.steps.length;
    const steps = [...kept.steps];
    steps[position] = step;
    this.#db.update(messages).set({ steps }).where(eq(messages.id, messageId)).run();
    this.#db
      .delete(stepResults)
      .where(and(eq(stepResults.messageId, messageId), eq(stepResults.position, position)))
      .run();
    this.#db
      .insert(stepResults)
      .values({ messageId, position, text: shortened(result, MAX_KEPT_RESULT) })
      .run();
    return position;
  }

  /** Withdraws what a reply asked for, because the reply is starting over. */
  withdraw(messageId: number): void {
    this.#db
      .update(approvals)
      .set({ status: "expired" })
      .where(and(eq(approvals.messageId, messageId), eq(approvals.status, "waiting")))
      .run();
  }

  hasWaiting(messageId: number): boolean {
    return this.forMessages([messageId]).some(({ status }) => status === "waiting");
  }

  forMessages(messageIds: number[]): Approval[] {
    if (messageIds.length === 0) return [];
    return this.#db
      .select()
      .from(approvals)
      .where(inArray(approvals.messageId, messageIds))
      .orderBy(asc(approvals.createdAt))
      .all();
  }

  /** After the time is over nobody knows what happened, so the action is never tried again. */
  async #runInTime(sourceId: string, tool: ToolRow, { input, botId, threadId }: Approval) {
    const stop = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<Outcome & { status: "unknown" }>((resolve) => {
      timer = setTimeout(() => {
        resolve({ status: "unknown", result: `This took too long. ${UNCLEAR}` });
        stop.abort();
      }, ACTION_MS);
    });
    try {
      const work = this.#run(sourceId, tool, input, {
        ...{ botId: botId ?? undefined, threadId, signal: stop.signal, long: true },
      });
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  async #run(
    sourceId: string,
    tool: ToolRow,
    input: Record<string, unknown>,
    { botId, threadId, signal, long }: RunFor,
  ): Promise<Outcome> {
    try {
      const source = await this.#source(sourceId);
      const answer: CallResult = await source.call(tool.name, input, signal, botId, long, threadId);
      this.#signedOut(sourceId, false);
      return {
        status: answer.isError ? "failed" : "done",
        result: answer.text,
        ...(answer.images && { images: answer.images }),
      };
    } catch (error) {
      if (error instanceof SignInError) this.#signedOut(sourceId, true);
      if (error instanceof NotStartedError) {
        const refused = error instanceof RefusedError && { refused: true };
        return { status: "failed", result: `${error.message} Nothing was done.`, ...refused };
      }
      if (error instanceof AnsweredError && error.untouched) {
        const said = `The tool turned the request away and did nothing. It said: ${error.message}`;
        return { status: "failed", result: said };
      }
      if (error instanceof PartlyError) return { status: "unknown", result: error.message };
      const what =
        error instanceof AnsweredError
          ? `The tool answered with an error: ${error.message}`
          : error instanceof LateError
            ? "The tool took too long to answer."
            : "The connection failed while this was running.";
      // Only something that looks may be tried again: anything else may already have happened.
      return this.#looks(sourceId, tool, input)
        ? { status: "failed", result: `${what} It only reads, so it can be tried again.` }
        : { status: "unknown", result: `${what} ${UNCLEAR}` };
    }
  }

  #looks(sourceId: string, tool: ToolRow, input: Record<string, unknown>): boolean {
    const actions = composioActions(tool.name, input);
    if (actions) return actions.every(({ reads }) => reads);
    const source = this.sources().find(({ id }) => id === sourceId);
    return !!source && !tool.changes && onlyLooks({ source: source.name, tool: tool.name });
  }

  #keepList(sourceId: string, ms: number): void {
    const kept = Math.min(LIST_MS.most, Math.max(LIST_MS.least, ms));
    this.#listUntil.set(sourceId, Date.now() + kept);
  }

  /** Reads old lists again, without making the reply wait for it. */
  #renewLists(sourceIds: Set<string>): void {
    for (const id of sourceIds) {
      if ((this.#listUntil.get(id) ?? Number.POSITIVE_INFINITY) > Date.now()) continue;
      this.#keepList(id, 0);
      void this.refresh(id).catch(() => {});
    }
  }

  /** Reads the servers' lists again. One that is away keeps what it had. */
  async refreshAll(): Promise<void> {
    const servers = this.sources().filter(({ kind }) => kind === "mcp");
    await Promise.allSettled(servers.map(({ id }) => this.refresh(id)));
  }

  #listed(sourceId: string): boolean {
    return !!this.#db.select().from(tools).where(eq(tools.sourceId, sourceId)).get();
  }

  /** Whether this source last refused us, so that Settings can say so and not only the bot. */
  lapsed(sourceId: string): boolean {
    return this.#lapsed.has(sourceId);
  }

  #signedOut(sourceId: string, out: boolean): void {
    if (this.#lapsed.has(sourceId) === out) return;
    if (out) this.#lapsed.add(sourceId);
    else this.#lapsed.delete(sourceId);
    this.#events.changed();
  }

  async #source(id: string): Promise<ToolSource> {
    let source = this.#sources.get(id);
    if (!source) {
      const row = this.#db.select().from(toolSources).where(eq(toolSources.id, id)).get();
      if (!row) throw new NotStartedError("This tool was removed.");
      const opening = this.#open(row).then((opened) => {
        opened.onToolsChanged?.(() => void this.refresh(id).catch(() => {}));
        opened.onQuestion?.(({ threadId, botId, tool }, asked, signal) => {
          const bot = this.#botName(botId);
          return this.questions.ask({ threadId, bot, source: row.name, tool }, asked, signal);
        });
        return opened;
      });
      source = opening;
      this.#sources.set(id, opening);
      opening.catch(() => {
        // A newer one may have taken its place already.
        if (this.#sources.get(id) === opening) this.#sources.delete(id);
      });
    }
    return source;
  }

  #toolsOf(botId: string): { source: SourceRow; tool: ToolRow }[] {
    return this.#db
      .select({ source: toolSources, tool: tools, allowed: botToolSources.allowed })
      .from(botToolSources)
      .innerJoin(toolSources, eq(toolSources.id, botToolSources.sourceId))
      .innerJoin(tools, eq(tools.sourceId, toolSources.id))
      .where(eq(botToolSources.botId, botId))
      .orderBy(asc(toolSources.name), asc(tools.name))
      .all()
      .filter(({ tool }) => tool.rule !== "off")
      .map(({ source, tool, allowed }) => {
        // A tool that says something else now is another tool, and one that changes things asks.
        const own =
          Object.hasOwn(allowed, tool.name) &&
          allowed[tool.name] === tool.fingerprint &&
          !tool.changes;
        return { source, tool: own ? { ...tool, rule: "allow" as const } : tool };
      });
  }

  /** True unless the bot is known and set to follow the rules of its tools. */
  #asksAlways(botId: string): boolean {
    return this.#permission(botId) === "ask";
  }

  /** A bot that cannot be read is treated as the strictest one. */
  #permission(botId: string): "ask" | "auto" | "smart" {
    const row = this.#db
      .select({ permission: bots.permission })
      .from(bots)
      .where(eq(bots.id, botId))
      .get();
    return row?.permission ?? "ask";
  }

  #botName(id: string | null): string {
    const row = id && this.#db.select().from(bots).where(eq(bots.id, id)).get();
    return row ? row.name : "Deleted bot";
  }

  /** What the owner said to a question. The log keeps that they answered, and never what. */
  answerQuestion(id: string, values: Values | null): void {
    const { bot, source, tool } = this.questions.answer(id, values);
    const by = "you, to its question";
    this.#log({
      bot,
      source,
      tool,
      decision: values ? "approved" : "declined",
      by,
      result: "none",
    });
  }

  /** How often a bot used each tool with success, by the names of source and tool. */
  #usedBy(bot: string): Map<string, number> {
    const rows = this.#db
      .select({ source: auditLog.source, tool: auditLog.tool, times: count() })
      .from(auditLog)
      .where(and(eq(auditLog.bot, bot), eq(auditLog.result, "done")))
      .groupBy(auditLog.source, auditLog.tool)
      .all();
    return new Map(rows.map(({ source, tool, times }) => [`${source} ${tool}`, times]));
  }

  #logEnd(id: number, status: Outcome["status"], refused = false): void {
    const end = refused
      ? ({ decision: "blocked", by: "rule", result: "none" } as const)
      : { result: status };
    this.#db.update(auditLog).set(end).where(eq(auditLog.id, id)).run();
  }

  #log(entry: Audit, caller?: Caller, input?: Record<string, unknown>): number {
    const auditId = Number(this.#db.insert(auditLog).values(entry).run().lastInsertRowid);
    if (caller && input) {
      const text = actionLine(entry.source, entry.tool, input);
      this.#db.insert(auditWords).values({ auditId, messageId: caller.messageId, text }).run();
    }
    return auditId;
  }

  /** What the owner's own rules say about an action. They only ever make it stricter. */
  #ruled(botId: string, source: SourceRow, tool: string, input: Record<string, unknown>) {
    const mine = or(isNull(ownerRules.botId), eq(ownerRules.botId, botId));
    const rules = this.#db.select().from(ownerRules).where(mine).all();
    const looks = onlyLooks({ source: source.name, tool });
    return judgeRules(rules, { source, tool, input, looks });
  }
}

/** The same for the same action, in whatever order its parts were written. */
function actionHash({ source, tool, input }: Pick<Approval, "source" | "tool" | "input">): string {
  const sorted = JSON.stringify([source, tool, input], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
  return createHash("sha256").update(sorted).digest("hex");
}

const forbids = (rule: string) =>
  `The owner's rule forbids this: ${JSON.stringify(rule)}. Nothing was done, and they were not asked. Do not try another way.`;

const UNCLEAR =
  "It may or may not have happened. Do not repeat it: check first, or tell the owner.";

function refuse(text: string): ToolResult {
  return { text, isError: true };
}

function fingerprintOf({ name, description, inputSchema, changes }: ToolInfo): string {
  const text = JSON.stringify([name, description, inputSchema, changes]);
  return createHash("sha256").update(text).digest("base64url");
}

/**
 * A service that speaks of its own tools, as Composio's search does, uses the name it gave them and
 * not ours. That name is taken when exactly one tool has it. The same rules then apply to it.
 */
function byOwnName<T extends { tool: { name: string } }>(
  offered: Map<string, T>,
  name: string,
): T | undefined {
  const [first, ...others] = [...offered.values()].filter((entry) => entry.tool.name === name);
  return others.length === 0 ? first : undefined;
}

/** Engines allow few characters in a name. The short hash keeps two long names apart. */
function nameFor({ source, tool }: { source: SourceRow; tool: ToolRow }): string {
  const plain = `${source.name}_${tool.name}`;
  const safe = plain.replace(/[^A-Za-z0-9_-]/g, "_");
  if (safe === plain && safe.length <= MAX_NAME) return safe;
  const hash = createHash("sha256").update(plain).digest("hex").slice(0, 6);
  return `${safe.slice(0, MAX_NAME - 7)}_${hash}`;
}

/** What the bot asked for, and for its browser the page it ended on. Never what came back. */
function stepAbout(isBrowser: boolean, input: Record<string, unknown>, result: string): string {
  const asked = JSON.stringify(input).slice(0, MAX_ABOUT);
  const [, address] = (isBrowser && /^Address: (\S+)/.exec(result)) || [];
  if (!address || !URL.canParse(address)) return asked;
  const { origin, pathname } = new URL(address);
  return `${asked} at ${(origin + pathname).slice(0, MAX_ABOUT).replace(/[[\]]/g, encodeURIComponent)}`;
}

export type KeptImages = Pick<
  Approval,
  "id" | "messageId" | "threadId" | "botId" | "source" | "tool"
> & {
  /** Empty when they had to be let go. */
  images: ToolImage[];
  /** How many there were. */
  count: number;
  tries: number;
};

interface RunFor {
  botId?: string | undefined;
  threadId?: string | undefined;
  signal?: AbortSignal | undefined;
  /** The owner approved it, so it may take far longer than a look. */
  long?: boolean | undefined;
}

/** What a bot gets back, and whether the action is still waiting for the owner. */
type Answer = ToolResult & { waits?: boolean };

const DECLINED =
  "The owner declined exactly this. Nothing was done. Do not ask for it again unless they ask for it.";
/** They answer with pictures of a window, which are out of date after the next step. */
/** A little longer than the page offers it: `PREVIEW_MS` in the web app's `talk.ts`. */
const TAKE_BACK_MS = 3_000;
/** They change nothing in a window. */
const NO_PICTURE = new Set([USE_WINDOW, "cursor_position"]);
/** Started by the owner's own words, now or when they wrote the schedule. */
const OWN_TASKS = ["app", "telegram", "voice", "schedule"] as const;
const isOwnTask = (via: string | undefined) => OWN_TASKS.some((one) => one === via);

const isApps = ({ kind, target }: SourceRow) => kind === "builtin" && target === "apps";
const isScreen = ({ kind, target }: SourceRow) => kind === "builtin" && target === "screen";

/** How one run of a tool ended. */
type Outcome = {
  status: "done" | "failed" | "unknown";
  result: string;
  images?: ToolImage[];
  /** A rule of the source itself forbade it, so it counts as refused and not as failed. */
  refused?: boolean;
};

type Entry = { source: SourceRow; tool: ToolRow };

const FIND = "find_tools";
const USE = "use_tool";

/** The apps whose tools are looked up when needed, with their names. The largest go first. */
function shelve(all: Entry[]): Map<string, string> {
  const counts = new Map<string, { source: SourceRow; count: number }>();
  for (const { source } of all) {
    const count = (counts.get(source.id)?.count ?? 0) + 1;
    counts.set(source.id, { source, count });
  }
  const shelved = new Map<string, string>();
  let left = all.length;
  for (const { source, count } of [...counts.values()].sort((a, b) => b.count - a.count)) {
    if (left <= MAX_TOOLS_AT_ONCE || (count <= SMALL_APP && left <= 2 * MAX_TOOLS_AT_ONCE)) break;
    if (source.kind === "builtin") continue;
    shelved.set(source.id, source.name);
    left -= count;
  }
  return shelved;
}

const looksOnly = ({ source, tool }: Entry, input: Record<string, unknown>) =>
  autoKind(source, tool, input, onlyLooks({ source: source.name, tool: tool.name })) === "look";

function lookupSpecs(apps: string[], reads: (input: unknown) => boolean) {
  return [
    {
      reads: true,
      name: FIND,
      description: `Finds the tools of these connected apps: ${apps.join(", ")}. They have too many to list here. Say in a few words what you want to do, with the name of the app. You get the names, descriptions and inputs of the tools that fit. Then run one with ${USE}.`,
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "For example: clickup create task" } },
        required: ["query"],
      },
    },
    {
      reads,
      name: USE,
      description: `Runs a tool that ${FIND} found.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: `The name as ${FIND} gave it.` },
          input: { type: "object", description: "What the tool's own inputSchema asks for." },
        },
        required: ["name", "input"],
      },
    },
  ];
}

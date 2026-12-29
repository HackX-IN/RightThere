import { and, asc, desc, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { z } from "zod";
import type { Chat } from "./chat.ts";
import type { Db } from "./db.ts";
import type { Events } from "./events.ts";
import { ownerZone, zone } from "./owner.ts";
import { bots, messages, type ScheduleRule, scheduleRuns, schedules } from "./schema.ts";
import { NotStartedError, type ToolSource } from "./tool-source.ts";
import { ToolboxError } from "./toolbox.ts";

const CHECK_MS = 15_000;
/** A run this late is left out: yesterday's morning briefing helps nobody. */
const TOO_LATE_MS = 12 * 3_600_000;
/** From here on the bot is told that it is late. */
const LATE_MS = 30 * 60_000;
const MAX_SCHEDULES = 100;
const DAY_MS = 86_400_000;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00.");
/** The last day on which a schedule that repeats still runs. */
const until = z.iso.date().optional();
export const scheduleRule = z.discriminatedUnion("repeat", [
  z.object({ repeat: z.literal("once"), date: z.iso.date(), time }),
  z.object({
    repeat: z.literal("weekly"),
    days: z.array(z.int().min(0).max(6)).min(1).max(7),
    time,
    until,
  }),
  z.object({ repeat: z.literal("monthly"), day: z.int().min(1).max(31), time, until }),
  z.object({ repeat: z.literal("hours"), every: z.int().min(1).max(24), until }),
]);
export const scheduleFields = z.object({
  botId: z.uuid(),
  title: z.string().trim().min(1).max(80),
  task: z.string().trim().min(1).max(4000),
  rule: scheduleRule,
  zone,
});

/** The first moment after `after` that fits, or nothing when there is none. */
export function nextRun(rule: ScheduleRule, timeZone: string, after: number): number | null {
  const next = nextFit(rule, timeZone, after);
  const last = "until" in rule ? rule.until : undefined;
  return next !== null && last && localParts(next, timeZone).date > last ? null : next;
}

function nextFit(rule: ScheduleRule, timeZone: string, after: number): number | null {
  if (rule.repeat === "hours") return after + rule.every * 3_600_000;
  const [hour = 0, minute = 0] = rule.time.split(":").map(Number);
  if (rule.repeat === "once") {
    const at = toMoment(Date.parse(rule.date), hour, minute, timeZone);
    return at > after ? at : null;
  }
  const today = Date.parse(localParts(after, timeZone).date);
  // Far enough for every month, whatever the day.
  for (let offset = 0; offset <= 62; offset++) {
    const day = new Date(today + offset * DAY_MS);
    if (rule.repeat === "weekly" && !rule.days.includes(day.getUTCDay())) continue;
    if (rule.repeat === "monthly") {
      const last = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0)).getUTCDate();
      if (day.getUTCDate() !== Math.min(rule.day, last)) continue;
    }
    const at = toMoment(day.getTime(), hour, minute, timeZone);
    if (at > after) return at;
  }
  return null;
}

function localParts(moment: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(moment);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return { date, asUtc: Date.parse(`${date}T${get("hour")}:${get("minute")}:${get("second")}Z`) };
}

/** Turns a time on the wall into a moment. A time that the clock change skips becomes the next one. */
function toMoment(day: number, hour: number, minute: number, timeZone: string): number {
  const wall = day + (hour * 60 + minute) * 60_000;
  const shift = (moment: number) => localParts(moment, timeZone).asUtc - moment;
  const first = wall - shift(wall);
  const second = wall - shift(first);
  return shift(second) === shift(first) ? second : Math.max(first, second);
}

export class Schedules {
  readonly #db: Db;
  readonly #chat: Chat;
  readonly #events: Events;
  #timer: NodeJS.Timeout | undefined;

  constructor(db: Db, chat: Chat, events: Events) {
    this.#db = db;
    this.#chat = chat;
    this.#events = events;
  }

  start(): void {
    this.check();
    this.#timer = setInterval(() => {
      try {
        this.check();
      } catch {
        // A write that failed, on a full disk for one, must not end the server. It tries again.
      }
    }, CHECK_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  list() {
    return this.#db.select().from(schedules).orderBy(asc(schedules.createdAt)).all();
  }

  /** The schedule that runs next, if that is within a day. */
  nextDue(now = Date.now()): { title: string; at: number } | null {
    let next: { title: string; at: number } | null = null;
    for (const { title, nextAt } of this.list()) {
      if (nextAt === null || nextAt > now + DAY_MS) continue;
      if (!next || nextAt < next.at) next = { title, at: nextAt };
    }
    return next;
  }

  /** The newest runs, with what became of each reply. */
  runs(scheduleId: string) {
    return this.#db
      .select({
        id: scheduleRuns.id,
        at: scheduleRuns.at,
        outcome: scheduleRuns.outcome,
        messageId: scheduleRuns.messageId,
        threadId: messages.threadId,
        status: messages.status,
      })
      .from(scheduleRuns)
      .leftJoin(messages, eq(messages.id, scheduleRuns.messageId))
      .where(eq(scheduleRuns.scheduleId, scheduleId))
      .orderBy(desc(scheduleRuns.id))
      .limit(50)
      .all();
  }

  add(input: z.infer<typeof scheduleFields>): string {
    if (this.list().length >= MAX_SCHEDULES)
      throw new ToolboxError("There are too many schedules.");
    const nextAt = this.#next(input.rule, input.zone);
    const row = this.#db
      .insert(schedules)
      .values({ ...input, nextAt })
      .returning({ id: schedules.id })
      .get();
    this.#events.changed();
    return row.id;
  }

  update(id: string, input: z.infer<typeof scheduleFields>): void {
    const next = this.#next(input.rule, input.zone);
    const old = this.#require(id);
    const over = nextRun(old.rule, old.zone, Date.now()) === null;
    // A paused schedule stays paused. One that was over is changed to be used again.
    const nextAt = old.nextAt === null && !over ? null : next;
    this.#db
      .update(schedules)
      .set({ ...input, nextAt, ...(old.botId !== input.botId && { threadId: null }) })
      .where(eq(schedules.id, id))
      .run();
    this.#events.changed();
  }

  setOn(id: string, on: boolean): void {
    const { rule, zone } = this.#require(id);
    const nextAt = on ? this.#next(rule, zone) : null;
    this.#db.update(schedules).set({ nextAt }).where(eq(schedules.id, id)).run();
    this.#events.changed();
  }

  remove(id: string): void {
    this.#db.delete(schedules).where(eq(schedules.id, id)).run();
    this.#events.changed();
  }

  runNow(id: string): void {
    this.#run(this.#require(id));
    this.#events.changed();
  }

  /** Starts what is due. The next time is saved in the same step, so a crash cannot repeat a run. */
  check(now = Date.now()): void {
    const due = this.#db
      .select()
      .from(schedules)
      .where(and(isNotNull(schedules.nextAt), lte(schedules.nextAt, now)))
      .all();
    for (const row of due) {
      // Counted from the planned time, so that a late check does not move every later run.
      const from =
        row.rule.repeat === "hours"
          ? now - ((now - (row.nextAt ?? now)) % (row.rule.every * 3_600_000))
          : now;
      const nextAt = nextRun(row.rule, row.zone, from);
      const save = () =>
        this.#db.update(schedules).set({ nextAt }).where(eq(schedules.id, row.id)).run();
      try {
        this.#db.transaction(() => {
          save();
          const late = now - (row.nextAt ?? now);
          // A single task has no next time, so it is better late than never.
          if (late > TOO_LATE_MS && row.rule.repeat !== "once") this.#record(row.id, "missed");
          else this.#run(row, late > LATE_MS ? row.nextAt : null);
        });
      } catch {
        // One task that cannot start must not stop the others or the server.
        save();
        this.#record(row.id, "missed");
      }
    }
    if (due.length > 0) this.#events.changed();
  }

  #run(row: typeof schedules.$inferSelect, dueAt: number | null = null): void {
    const open = this.#db
      .select({ id: messages.id })
      .from(scheduleRuns)
      .innerJoin(messages, eq(messages.id, scheduleRuns.messageId))
      .where(
        and(eq(scheduleRuns.scheduleId, row.id), inArray(messages.status, ["queued", "running"])),
      )
      .limit(1)
      .get();
    if (open) {
      this.#record(row.id, "busy");
      return;
    }
    const threadId = row.threadId ?? this.#chat.directThread(row.botId);
    const task = dueAt
      ? `${row.task}\n\n(This was due at ${inZone(dueAt, row.zone)}, but RightThere was not running.)`
      : row.task;
    const reply = this.#chat.startTask(threadId, row.botId, task, "schedule");
    this.#db.update(schedules).set({ threadId }).where(eq(schedules.id, row.id)).run();
    this.#record(row.id, "ran", reply);
  }

  #record(scheduleId: string, outcome: "ran" | "missed" | "busy", messageId?: number): void {
    this.#db.insert(scheduleRuns).values({ scheduleId, outcome, messageId }).run();
  }

  #next(rule: ScheduleRule, timeZone: string): number {
    const next = nextRun(rule, timeZone, Date.now());
    if (next === null)
      throw new ToolboxError("This time is already over. Check the time and the last day.");
    return next;
  }

  #require(id: string) {
    const row = this.#db.select().from(schedules).where(eq(schedules.id, id)).get();
    if (!row) throw new ToolboxError("This schedule was removed.");
    return row;
  }
}

const inZone = (moment: number | null | undefined, timeZone: string) =>
  `${new Date(moment ?? 0).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short", timeZone })}, ${timeZone}`;

const planInput = scheduleFields.omit({ botId: true, zone: true });
const removeInput = z.object({ id: z.uuid(), title: z.string().max(80) });

/** Lets a bot plan its own work. Making or removing a schedule waits for the owner. */
export function scheduleTools(db: Db, schedules: () => Schedules): ToolSource {
  return {
    list: async () => [
      {
        name: "list",
        description:
          "Lists your schedules: tasks that RightThere starts for you at set times. Returns the id, title, task, rule and next run of each. Look here before you add, change or remove one.",
        inputSchema: z.toJSONSchema(z.object({})),
        changes: false,
        safe: true,
      },
      {
        name: "add",
        description:
          'Plans a task that you do later, once or again and again, such as "remind me tomorrow at 9" or "every weekday at 8". Write the task as a complete instruction to yourself for that moment, without the time: "Remind the owner to call Kim", not "Every day at 9, remind…". Weekly days are 0 for Sunday to 6 for Saturday. When the owner says until when, give the last day as until. Times are the owner\'s local time. To change a schedule, remove it and add a new one.',
        inputSchema: z.toJSONSchema(planInput),
        changes: true,
      },
      {
        name: "remove",
        description:
          "Removes one of your schedules for good, so it never runs again. Use it only when the owner asks to stop or delete it. List your schedules first and take the id and the exact title from there.",
        inputSchema: z.toJSONSchema(removeInput),
        changes: true,
      },
    ],
    refusal: (tool, input, botId) => {
      if (tool !== "remove") return undefined;
      const wanted = removeInput.safeParse(input);
      const known = schedules()
        .list()
        .some(
          (row) =>
            row.botId === botId && row.id === wanted.data?.id && row.title === wanted.data?.title,
        );
      return known ? undefined : "You have no schedule with this id and title.";
    },
    call: async (tool, input, _signal, botId) => {
      const bot = db
        .select()
        .from(bots)
        .where(eq(bots.id, botId ?? ""))
        .get();
      if (!bot) throw new NotStartedError("This bot was deleted.");
      const own = schedules()
        .list()
        .filter((row) => row.botId === bot.id);
      if (tool === "add") {
        const fields = planInput.parse(input);
        const zone = ownerZone(db);
        try {
          const id = schedules().add({ ...fields, botId: bot.id, zone });
          const next = schedules()
            .list()
            .find((row) => row.id === id)?.nextAt;
          return { text: `The schedule is saved. It runs next at ${inZone(next, zone)}.` };
        } catch (error) {
          // Refused before anything was saved, so the bot may correct it.
          if (error instanceof ToolboxError) throw new NotStartedError(error.message);
          throw error;
        }
      }
      if (tool === "remove") {
        const { id, title } = removeInput.parse(input);
        if (!own.some((row) => row.id === id && row.title === title)) {
          throw new NotStartedError("You have no schedule with this id and title.");
        }
        schedules().remove(id);
        return { text: "The schedule is removed." };
      }
      return {
        text: JSON.stringify(
          own.map(({ id, title, task, rule, zone, nextAt }) => ({
            id,
            title,
            task,
            rule,
            next: nextAt ? inZone(nextAt, zone) : "paused",
          })),
        ),
      };
    },
    close: async () => {},
  };
}

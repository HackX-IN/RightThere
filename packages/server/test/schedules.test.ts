import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { nextRun, scheduleTools } from "../src/schedules.ts";
import { type ScheduleRule, schedules as table, threadBots } from "../src/schema.ts";
import { addBuiltins } from "../src/tool-settings.ts";
import { NotStartedError } from "../src/tool-source.ts";
import { start, untilAborted } from "./helpers.ts";

const at = (text: string) => Date.parse(text);
const next = (...args: Parameters<typeof nextRun>) => {
  const found = nextRun(...args);
  return found === null ? null : new Date(found).toISOString();
};

describe("the next run", () => {
  it("finds the next chosen weekday in the owner's zone", () => {
    const rule: ScheduleRule = { repeat: "weekly", days: [1, 2, 3, 4, 5], time: "08:00" };
    // Friday 08:00 in Berlin is 07:00 UTC in winter; the next one is on Monday.
    expect(next(rule, "Europe/Berlin", at("2026-12-25T06:59:00Z"))).toBe(
      "2026-12-25T07:00:00.000Z",
    );
    expect(next(rule, "Europe/Berlin", at("2026-12-25T07:00:00Z"))).toBe(
      "2026-12-28T07:00:00.000Z",
    );
  });

  it("keeps the time on the wall when the clocks change", () => {
    const rule: ScheduleRule = { repeat: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "08:00" };
    expect(next(rule, "Europe/Berlin", at("2026-03-28T08:00:00Z"))).toBe(
      "2026-03-29T06:00:00.000Z",
    );
    const skipped = { ...rule, time: "02:30" };
    expect(next(skipped, "Europe/Berlin", at("2026-03-28T12:00:00Z"))).toBe(
      "2026-03-29T01:30:00.000Z",
    );
  });

  it("uses the last day of a short month", () => {
    const rule = { repeat: "monthly", day: 31, time: "09:00" } as const;
    expect(next(rule, "UTC", at("2027-02-01T00:00:00Z"))).toBe("2027-02-28T09:00:00.000Z");
  });

  it("runs a single date once", () => {
    const rule = { repeat: "once", date: "2026-12-26", time: "09:00" } as const;
    expect(next(rule, "Asia/Kolkata", at("2026-12-25T00:00:00Z"))).toBe("2026-12-26T03:30:00.000Z");
    expect(next(rule, "Asia/Kolkata", at("2026-12-27T00:00:00Z"))).toBeNull();
  });
});

const daily: ScheduleRule = { repeat: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "08:00" };
const fields = { title: "Inbox", task: "Summarise my inbox.", rule: daily, zone: "UTC" };

describe("schedules", () => {
  it("runs once when due, in the bot's own chat, and shows the run", async () => {
    const world = start(async function* () {
      yield "Nothing new.";
    });
    const botId = await world.addBot("Mira");
    const { id } = await world.api.schedules.add({ ...fields, botId });
    const due = world.schedules.list()[0]?.nextAt ?? 0;
    world.schedules.check(due);
    world.schedules.check(due);
    const [run, ...others] = await world.api.schedules.runs({ id });
    expect(others).toEqual([]);
    const messages = await world.settled(run?.threadId ?? "");
    expect(messages.map(({ text, via }) => [text, via])).toEqual([
      ["Summarise my inbox.", "schedule"],
      ["Nothing new.", "schedule"],
    ]);
    expect(world.schedules.list()[0]?.nextAt).toBe(due + 86_400_000);
  });

  it("leaves out a run that is far too late, and one that would overlap", async () => {
    const world = start(async function* (_request, signal) {
      yield "";
      await untilAborted(signal);
    });
    const botId = await world.addBot("Mira");
    const { id } = await world.api.schedules.add({ ...fields, botId });
    const due = world.schedules.list()[0]?.nextAt ?? 0;
    world.schedules.check(due + 13 * 3_600_000);
    await world.api.schedules.runNow({ id });
    await world.api.schedules.runNow({ id });
    const runs = await world.api.schedules.runs({ id });
    expect(runs.map(({ outcome }) => outcome)).toEqual(["busy", "ran", "missed"]);
    world.chat.stop();
  });

  it("runs a single task late rather than never, and says that it is late", async () => {
    const world = start(async function* () {
      yield "Call Kim.";
    });
    const botId = await world.addBot("Mira");
    const rule: ScheduleRule = { repeat: "once", date: "2099-01-05", time: "09:00" };
    const { id } = await world.api.schedules.add({ ...fields, botId, rule });
    const due = world.schedules.list()[0]?.nextAt ?? 0;
    world.schedules.check(due + 20 * 3_600_000);
    const [run] = await world.api.schedules.runs({ id });
    expect(run?.outcome).toBe("ran");
    const [task] = await world.settled(run?.threadId ?? "");
    expect(task?.text).toMatch(/^Summarise my inbox\.[\s\S]*due at Monday.* 09:00, UTC/);
    expect(world.schedules.list()[0]?.nextAt).toBeNull();
  });

  it("does not queue a second run while one is open, however often it is asked", async () => {
    const world = start(async function* (_request, signal) {
      yield "";
      await untilAborted(signal);
    });
    const botId = await world.addBot("Mira");
    const { id } = await world.api.schedules.add({ ...fields, botId });
    for (let i = 0; i < 4; i++) await world.api.schedules.runNow({ id });
    const runs = await world.api.schedules.runs({ id });
    expect(runs.map(({ outcome }) => outcome)).toEqual(["busy", "busy", "busy", "ran"]);
    world.chat.stop();
  });

  it("stays paused when it is edited, but a finished single task can be used again", async () => {
    const world = start(async function* () {
      yield "ok";
    });
    const botId = await world.addBot("Mira");
    const { id } = await world.api.schedules.add({ ...fields, botId });
    const nextAt = () => world.schedules.list()[0]?.nextAt;
    world.schedules.setOn(id, false);
    await world.api.schedules.update({ id, ...fields, botId, title: "New" });
    expect(world.schedules.list()[0]).toMatchObject({ title: "New", nextAt: null });
    const once = (date: string): ScheduleRule => ({ repeat: "once", date, time: "09:00" });
    world.db
      .update(table)
      .set({ rule: once("2020-01-05") })
      .run();
    await world.api.schedules.update({ id, ...fields, botId, rule: once("2099-01-05") });
    expect(nextAt()).toBe(at("2099-01-05T09:00:00Z"));
  });

  it("does not let one that cannot start stop the others", async () => {
    const world = start(async function* () {
      yield "Done.";
    });
    const [ana, mira] = [await world.addBot("Ana"), await world.addBot("Mira")];
    const broken = await world.api.schedules.add({ ...fields, botId: ana });
    const fine = await world.api.schedules.add({ ...fields, botId: mira });
    await world.api.schedules.runNow({ id: broken.id });
    const [first] = await world.api.schedules.runs({ id: broken.id });
    await world.settled(first?.threadId ?? "");
    world.db.delete(threadBots).where(eq(threadBots.botId, ana)).run();
    const due = world.schedules.list()[0]?.nextAt ?? 0;
    world.schedules.check(due);
    expect((await world.api.schedules.runs({ id: broken.id }))[0]?.outcome).toBe("missed");
    expect((await world.api.schedules.runs({ id: fine.id }))[0]?.outcome).toBe("ran");
    expect(world.schedules.list()[0]?.nextAt).toBe(due + 86_400_000);
    world.chat.stop();
  });

  it("pauses, and refuses a time that is over", async () => {
    const world = start(async function* () {});
    const botId = await world.addBot("Mira");
    const { id } = await world.api.schedules.add({ ...fields, botId });
    await world.api.schedules.setOn({ id, on: false });
    world.schedules.check(Date.now() + 10 * 86_400_000);
    expect(await world.api.schedules.runs({ id })).toEqual([]);
    const past = { repeat: "once", date: "2020-01-01", time: "08:00" } as const;
    await expect(world.api.schedules.add({ ...fields, botId, rule: past })).rejects.toThrow("over");
  });
});

describe("our own tools", () => {
  it("are on for every bot, ask before a change, and cannot be removed", async () => {
    let request: { source: string } | undefined;
    const world: ReturnType<typeof start> = start(
      async function* ({ tools }) {
        const { rule: _, ...plan } = { ...fields, zone: undefined };
        await tools?.call("schedules_list", {});
        await tools?.call("schedules_add", { title: plan.title, task: plan.task, rule: daily });
        yield "It waits for you.";
      },
      undefined,
      undefined,
      async (row) => {
        request = { source: row.kind };
        return scheduleTools(world.db, () => world.schedules);
      },
    );
    const early = await world.addBot("Early");
    await addBuiltins(world.db, world.toolbox, ["schedules"]);
    await addBuiltins(world.db, world.toolbox, ["schedules"]);
    const late = await world.addBot("Late");
    expect(request).toEqual({ source: "builtin" });
    const [source, ...more] = await world.api.tools.list();
    expect(more).toEqual([]);
    expect(source?.botIds.sort()).toEqual([early, late].sort());
    expect(source?.tools.map(({ name, rule }) => [name, rule])).toEqual([
      ["add", "ask"],
      ["list", "allow"],
      ["remove", "ask"],
    ]);
    await expect(world.api.tools.remove({ id: source?.id ?? "" })).rejects.toThrow("part of");

    const thread = await world.api.threads.create({ title: "Late", botIds: [late] });
    await world.api.messages.send({ threadId: thread.id, text: "Every day at 8, my inbox." });
    const messages = await world.settled(thread.id);
    expect(await world.api.schedules.list()).toEqual([]);
    const action = messages.at(-1)?.actions[0];
    expect(action?.status).toBe("waiting");
    await world.api.approvals.approve({ id: action?.id ?? "" });
    expect((await world.api.schedules.list())[0]).toMatchObject({ botId: late, title: "Inbox" });
    world.chat.stop();
  });

  it("says that nothing was saved when the time is over, so the bot can correct it", async () => {
    const world = start(async function* () {});
    const botId = await world.addBot("Mira");
    const tools = scheduleTools(world.db, () => world.schedules);
    const plan = { title: "Kim", task: "Call Kim.", rule: { repeat: "once", time: "09:00" } };
    const add = (date: string) =>
      tools.call("add", { ...plan, rule: { ...plan.rule, date } }, undefined, botId);
    await expect(add("2020-01-05")).rejects.toThrow(NotStartedError);
    expect((await add("2099-01-05")).text).toMatch(/next at Monday.* 09:00/);
  });

  it("refuses to remove a schedule of another bot", async () => {
    const world = start(async function* () {});
    const mine = await world.addBot("Mira");
    const other = await world.addBot("Otto");
    const { id } = await world.api.schedules.add({ ...fields, botId: mine });
    const tools = scheduleTools(world.db, () => world.schedules);
    await expect(tools.call("remove", { id, title: "Inbox" }, undefined, other)).rejects.toThrow(
      NotStartedError,
    );
    expect(world.db.select().from(table).where(eq(table.id, id)).get()).toBeDefined();
  });
});

it("stops after the last day of a repeating schedule", () => {
  const rule = { repeat: "weekly", days: [1], time: "09:00", until: "2026-01-12" } as const;
  const from = Date.parse("2026-01-06T00:00:00Z");
  const last = nextRun({ ...rule, days: [...rule.days] }, "UTC", from);
  expect(last).toBe(Date.parse("2026-01-12T09:00:00Z"));
  expect(nextRun({ ...rule, days: [...rule.days] }, "UTC", last ?? 0)).toBeNull();
});

it("does not ask the owner to remove a schedule that is not there", () => {
  const source = scheduleTools({} as never, () => ({ list: () => [] }) as never);
  const wrong = { id: "7d1f1c1e-0000-4000-8000-000000000000", title: "Gone" };
  expect(source.refusal?.("remove", wrong, "bot")).toContain("no schedule");
  expect(source.refusal?.("add", {}, "bot")).toBeUndefined();
});

describe("what quitting would miss", () => {
  it("names the next schedule within a day, and nothing later or paused", async () => {
    const world = start(async function* () {
      yield "Done.";
    });
    const botId = await world.addBot("Mira");
    expect(world.schedules.nextDue()).toBeNull();
    const { id } = await world.api.schedules.add({ ...fields, botId });
    const nextAt = world.schedules.list()[0]?.nextAt ?? 0;
    expect(world.schedules.nextDue(nextAt - 60_000)).toEqual({ title: "Inbox", at: nextAt });
    expect(world.schedules.nextDue(nextAt - 2 * 86_400_000)).toBeNull();
    await world.api.schedules.setOn({ id, on: false });
    expect(world.schedules.nextDue(nextAt - 60_000)).toBeNull();
  });
});

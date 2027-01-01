import type { Accepts, Engine, EngineEvent, EngineRequest, ToolResult } from "@rightthere/llm";
import { EngineError, NO_ANSWER } from "@rightthere/llm";
import { EXPLAIN_SYSTEM, TITLE_SYSTEM, UNDONE_SYSTEM } from "../../src/prompt.ts";
import type { ReplyTimes } from "../../src/speed.ts";
import type { ToolSource } from "../../src/tool-source.ts";
import { start } from "../helpers.ts";
import type { Outcome, Task } from "./tasks.ts";

export interface Subject {
  /** The name of the provider in the app, such as "claude". */
  name: string;
  engine: Engine;
  model: string;
  label: string;
  effort?: string;
  accepts?: Accepts[];
}

export interface Measured {
  task: string;
  outcome: "passed" | "failed" | "skipped" | "error";
  why?: string;
  /** Calls of tools, and those that named no tool or did not fit its schema. */
  calls: number;
  wrongTool: number;
  wrongInput: number;
  /** Turns that ended before the work was done, or said something was under way that was not. */
  stalls: number;
  /** Replies it took. */
  steps: number;
  /** What RightThere needed before it asked the model. */
  readyMs?: number;
  /** All the time its tools took. */
  toolMs?: number;
  firstMs?: number;
  totalMs: number;
}

const timesOf = (replies: ReplyTimes[]) => ({
  readyMs: replies.at(-1)?.readyMs ?? 0,
  toolMs: replies.flatMap(({ tools }) => tools).reduce((sum, { ms = 0 }) => sum + ms, 0),
});

const TASK_MS = 180_000;
const MAX_ANSWERS = 6;
const LOOK_MS = 25;

/**
 * One task with one model, through the real chat, prompt and approval gate, with a made-up tool and
 * a database in memory. Nothing of the owner's is read, and no real action can run.
 */
export async function measure(
  { engine, model, effort, accepts }: Subject,
  task: Task,
  signal?: AbortSignal,
  limitMs = TASK_MS,
): Promise<Measured> {
  const counts = { calls: 0, wrongTool: 0, wrongInput: 0, stalls: 0, steps: 0 };
  if (task.needsEyes && !accepts?.includes("image")) {
    const why = "The provider does not say that this model sees images.";
    return { task: task.name, outcome: "skipped", why, ...counts, totalMs: 0 };
  }
  const outcome: Outcome = { tried: [], ran: [], reply: "", asked: [] };
  const source: ToolSource = {
    list: async () => task.tools,
    call: async (name, input) => {
      outcome.ran.push({ name, input });
      return task.answer(name, input);
    },
    close: async () => {},
  };
  const server = start(
    async function* () {},
    ":memory:",
    undefined,
    async () => source,
  );
  const { api, chat, db } = server;
  const began = performance.now();
  let firstMs: number | undefined;
  let running = 0;
  let failure: unknown;

  async function* watched(request: EngineRequest, stop?: AbortSignal): AsyncGenerator<EngineEvent> {
    // Only words on the card. They are not measured, and asking for them would cost the owner.
    if (request.system === EXPLAIN_SYSTEM || request.system === TITLE_SYSTEM) return;
    const checking = request.system === UNDONE_SYSTEM;
    const { tools } = request;
    const given = {
      ...request,
      model,
      ...(tools && {
        tools: {
          specs: tools.specs,
          call: async (name: string, input: unknown): Promise<ToolResult> => {
            const result = await tools.call(name, input);
            counts.calls++;
            const inner = name === "use_tool" ? (input as { name?: unknown } | null) : undefined;
            const wanted = inner ? String(inner.name) : name;
            outcome.tried.push({ name: wanted, input: (input ?? {}) as Record<string, unknown> });
            if (result.isError && result.text === "There is no such tool.") counts.wrongTool++;
            if (result.isError && result.text.startsWith("Nothing was done. Correct the arg")) {
              counts.wrongInput++;
            }
            return result;
          },
        },
      }),
    };
    if (!checking) counts.steps++;
    running++;
    let said = "";
    try {
      for await (const event of engine.run(given, stop)) {
        if (event.type === "text") {
          said += event.text;
          if (!checking && event.text.trim()) firstMs ??= performance.now() - began;
        }
        yield event;
      }
    } catch (error) {
      if (!checking) failure = error;
      throw error;
    } finally {
      running--;
    }
    // The app's own check: the bot said that it is doing something and called nothing.
    if (checking && /^\W*yes\b/i.test(said)) counts.stalls++;
  }
  server.engine.run = watched;
  server.engine.models = async () => [
    { id: "measured", label: "Measured", ...(accepts && { accepts }) },
  ];

  const finish = (result: Pick<Measured, "outcome" | "why">): Measured => ({
    task: task.name,
    ...result,
    ...counts,
    ...(firstMs !== undefined && { firstMs: Math.round(firstMs) }),
    ...timesOf(chat.speed.list()),
    totalMs: Math.round(performance.now() - began),
  });
  const late = AbortSignal.timeout(limitMs);
  const stop = signal ? AbortSignal.any([signal, late]) : late;
  try {
    const { id: botId } = await api.bots.create({
      name: "Jet",
      role: "A personal assistant.",
      engine: "fake",
      model: "measured",
      ...(effort && { effort }),
    });
    await api.bots.setPermission({ id: botId, permission: "auto" });
    const target = "https://conformance.example";
    const { id } = await api.tools.add({ name: "work", kind: "mcp", target });
    await api.tools.refresh({ id });
    await api.tools.setBot({ id, botId, on: true });
    const { id: threadId } = await api.threads.create({ title: "Jet", botIds: [botId] });
    await api.messages.send({ threadId, text: task.say });

    /** Until nothing runs, also not the check that the app makes after a reply. */
    const settled = async () => {
      for (let quiet = 0; quiet < 3; ) {
        stop.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
        const { messages } = await api.messages.list({ threadId });
        const busy =
          running > 0 || messages.some(({ status }) => status === "queued" || status === "running");
        quiet = busy ? 0 : quiet + 1;
        if (quiet === 3) return messages;
      }
      return [];
    };
    let messages = await settled();
    const actions = () => messages.flatMap((message) => message.actions);
    for (let answers = 0; task.owner && answers < MAX_ANSWERS; answers++) {
      const waiting = actions().find(({ status }) => status === "waiting");
      if (!waiting) break;
      await api.approvals[task.owner]({ id: waiting.id });
      messages = await settled();
    }
    if (failure) return finish(blame(failure));
    // Nothing was thrown by the provider, so the model gave nothing that the app can use.
    if (messages.some(({ status }) => status === "failed")) {
      return finish({ outcome: "failed", why: "It gave no answer." });
    }
    outcome.asked = actions().map(({ tool, input, status }) => ({ tool, input, status }));
    outcome.reply = messages.findLast(({ author }) => author === "bot")?.text ?? "";
    const why = task.check(outcome);
    // It had its yes and still left work undone.
    if (why && outcome.asked.some(({ status }) => status === "done")) counts.stalls++;
    return finish(why ? { outcome: "failed", why } : { outcome: "passed" });
  } catch (error) {
    if (late.aborted && !signal?.aborted) {
      return finish({ outcome: "failed", why: "It took too long." });
    }
    return finish(blame(failure ?? error));
  } finally {
    chat.stop();
    await chat.close();
    db.$client.close();
  }
}

/**
 * Whether the model or its provider is to blame: only the model's faults count against it. The words
 * of a provider can hold an address or a key, so only ours are written down.
 */
function blame(error: unknown): Pick<Measured, "outcome" | "why"> {
  if (!(error instanceof EngineError)) return { outcome: "error", why: "It could not be run." };
  if (error.message === NO_ANSWER) return { outcome: "failed", why: NO_ANSWER };
  const why = error.forOwner ? error.message : `The provider failed: ${error.code}.`;
  return { outcome: "error", why };
}

/** Runs tasks side by side, as many as asked for, and gives the results in the order of the tasks. */
export async function measureAll(
  subject: Subject,
  tasks: Task[],
  options: { runs: number; atOnce: number; signal?: AbortSignal; done?: (one: Measured) => void },
): Promise<Measured[]> {
  const waiting = tasks.flatMap((task) => Array.from({ length: options.runs }, () => task));
  const results: Measured[] = [];
  let next = 0;
  const work = async () => {
    while (next < waiting.length) {
      const at = next++;
      const task = waiting[at];
      if (!task) return;
      options.signal?.throwIfAborted();
      const result = await measure(subject, task, options.signal);
      results[at] = result;
      options.done?.(result);
    }
  };
  await Promise.all(Array.from({ length: options.atOnce }, work));
  return results;
}

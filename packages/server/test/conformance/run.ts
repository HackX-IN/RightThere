// Measures how real models work with tools. It uses the owner's own plans and keys, so it is run by
// hand: pnpm conformance --help
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Engine } from "@rightthere/llm";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMeasured } from "../../src/measured.ts";
import { createEngines } from "../../src/providers.ts";
import * as schema from "../../src/schema.ts";
import { loadVaultKey, Vault } from "../../src/vault.ts";
import { filterTasks } from "./filters.ts";
import { document, HEADINGS, row, summarise } from "./report.ts";
import { measureAll } from "./runner.ts";
import { TASKS } from "./tasks.ts";

const ROOT = join(import.meta.dirname, "../../../..");
const MEASURED_FILE = join(ROOT, "packages/server/src/measured.json");
/** Billed by use, so they run only when the owner names them. */
const PAID = ["anthropic", "openai", "gemini", "openrouter"];
const HELP = `Measures how well models work with tools. It uses your own plans and keys.

  pnpm conformance                        every plan and local server that is ready, default model
  pnpm conformance --engine claude --model haiku --runs 3
  pnpm conformance --engine openai --model <id>   billed by use, so only when you name it

  --engine <name>   claude, codex, local, ${PAID.join(", ")}. Several with commas
  --model <id>      only with one engine. Left out, the first one the provider offers
  --effort <level>  how hard the model thinks, where the provider has levels
  --task <name>     only this task. Can be given several times
  --filters         30 sentences that have to become the right search, instead of the tasks
  --runs <number>   how often each task runs, 1 to 20. Default 1
  --save            keep the numbers for the app's model menu and docs/engines.md`;

const { values } = parseArgs({
  options: {
    engine: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    task: { type: "string", multiple: true },
    runs: { type: "string", default: "1" },
    filters: { type: "boolean", default: false },
    save: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

if (values.help) {
  console.log(HELP);
  process.exit(0);
}
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1 || runs > 20) fail("--runs takes a number from 1 to 20.");
const wanted = values.engine?.split(",").map((name) => name.trim());
if (values.model && wanted?.length !== 1) fail("--model needs exactly one --engine.");
const all = values.filters ? filterTasks() : TASKS;
const tasks = all.filter(({ name }) => !values.task || values.task.includes(name));
const unknownTask = values.task?.find((name) => !all.some((task) => task.name === name));
if (unknownTask) fail(`There is no task "${unknownTask}": ${all.map((t) => t.name).join(", ")}.`);
if (values.save && (values.task || values.filters)) {
  fail("--save needs the usual tasks, so leave --task and --filters out.");
}

const engines = createEngines(ownersVault());
const unknown = wanted?.find((name) => !Object.hasOwn(engines, name));
if (unknown) fail(`There is no engine "${unknown}": ${Object.keys(engines).join(", ")}.`);

const stop = new AbortController();
process.once("SIGINT", () => stop.abort(new Error("Stopped.")));
const { version }: { version: string } = JSON.parse(
  await readFile(join(ROOT, "package.json"), "utf8"),
);
const names = wanted ?? Object.keys(engines).filter((name) => !PAID.includes(name));
const found: NonNullable<Awaited<ReturnType<typeof measureEngine>>>[] = [];
let trouble = false;
for (const name of names) {
  if (stop.signal.aborted) break;
  try {
    const one = await measureEngine(name);
    if (one) found.push(one);
    else trouble ||= wanted !== undefined; // Only what the owner asked for by name has to be there.
  } catch {
    // One provider that is down must not cost the owner what the others gave.
    console.log(`${name}: ${stop.signal.aborted ? "stopped" : "left out, it could not be asked"}.`);
    trouble = true;
  }
}
await Promise.all(Object.values(engines).map((engine) => engine.close?.()));

if (found.length > 0) print([HEADINGS, ...found.map(({ one }) => row(one))]);
if (values.save && !stop.signal.aborted) {
  // A provider that was down says nothing about its model.
  const good = found.filter(({ results }) => results.every(({ outcome }) => outcome !== "error"));
  const same = (a: { engine: string; model: string }) =>
    good.some(({ one }) => one.engine === a.engine && one.model === a.model);
  const all = [...readMeasured().filter((old) => !same(old)), ...good.map(({ one }) => one)].sort(
    (a, b) => a.engine.localeCompare(b.engine) || a.label.localeCompare(b.label),
  );
  await writeFile(MEASURED_FILE, `${JSON.stringify(all, null, 2)}\n`);
  await writeFile(join(ROOT, "docs", "engines.md"), document(all, TASKS));
  console.log(
    `\nSaved ${good.length} of ${found.length}; one whose provider failed is not saved. Look at the changes before you commit.`,
  );
}
process.exit(trouble ? 1 : 0);

async function measureEngine(name: string) {
  const engine = engines[name] as Engine;
  const status = await engine.status(stop.signal);
  if (status.state !== "ready") {
    console.log(`${name}: left out, ${status.state.replace("_", " ")}.`);
    return undefined;
  }
  const models = await engine.models(stop.signal);
  const model = values.model ? models.find(({ id }) => id === values.model) : models[0];
  const id = values.model ?? model?.id;
  if (!id) {
    console.log(`${name}: left out, it offers no models.`);
    return undefined;
  }
  const label = model?.label ?? id;
  console.log(`\n${name}: ${label}, ${tasks.length} tasks, ${runs} time${runs === 1 ? "" : "s"}`);
  const effort = values.effort;
  const subject = {
    ...{ name, engine, model: id, label },
    ...(effort && { effort }),
    ...(model?.accepts && { accepts: model.accepts }),
  };
  const results = await measureAll(subject, tasks, {
    runs,
    // One computer answers one question at a time. More would only measure the queue.
    atOnce: name === "local" ? 1 : 3,
    signal: stop.signal,
    done: ({ task, outcome, why, totalMs }) =>
      console.log(
        `  ${outcome.padEnd(8)}${task.padEnd(13)}${(totalMs / 1000).toFixed(1).padStart(6)} s  ${why ?? ""}`,
      ),
  });
  trouble ||= results.some(({ outcome }) => outcome === "error");
  const date = new Date().toISOString().slice(0, 10);
  const who = { engine: name, model: id, label, date, app: version, ...(effort && { effort }) };
  return { one: summarise(who, results), results };
}

function print(rows: string[][]): void {
  const widths = HEADINGS.map((_, at) => Math.max(...rows.map((cells) => cells[at]?.length ?? 0)));
  console.log();
  for (const cells of rows) {
    console.log(cells.map((text, at) => text.padEnd(widths[at] ?? 0)).join("  "));
  }
}

/**
 * The keys the owner saved in the app, only to read. Without any, the plans still work. The app may
 * be running, so its data is never opened for writing.
 */
function ownersVault(): Pick<Vault, "get"> & Vault {
  const dataDir = resolve(process.env.RIGHTTHERE_DATA_DIR ?? join(homedir(), ".rightthere"));
  const path = join(dataDir, "rightthere.db");
  const none = { get: () => undefined } as unknown as Vault;
  if (!existsSync(path)) return none;
  try {
    const db = drizzle(new Database(path, { readonly: true, fileMustExist: true }), {
      schema,
      casing: "snake_case",
    });
    // Without a saved secret the key would be made here, which only the app should do.
    if (!db.select({ id: schema.secrets.id }).from(schema.secrets).limit(1).get()) return none;
    const keyFile = process.env.RIGHTTHERE_VAULT_KEY_FILE;
    return new Vault(db, loadVaultKey(db, { keyFile, account: dataDir }));
  } catch {
    console.log("Your saved keys could not be read, so only plans are measured.");
    return none;
  }
}

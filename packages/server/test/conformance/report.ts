import type { Measurement } from "../../src/measured.ts";
import type { Measured } from "./runner.ts";
import type { Task } from "./tasks.ts";

const middle = (values: number[]): number | undefined => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
};

/** One model's results as the numbers that are kept. */
export function summarise(
  who: Pick<Measurement, "engine" | "model" | "label" | "effort" | "date" | "app">,
  results: Measured[],
): Measurement {
  const counted = results.filter(({ outcome }) => outcome === "passed" || outcome === "failed");
  const sum = (key: "calls" | "wrongTool" | "wrongInput" | "stalls" | "steps") =>
    counted.reduce((total, one) => total + one[key], 0);
  const calls = sum("calls");
  const tasks: Measurement["tasks"] = {};
  for (const { task, outcome } of results) {
    tasks[task] ??= { passed: 0, runs: 0 };
    const at = tasks[task];
    if (outcome !== "passed" && outcome !== "failed") continue;
    at.runs++;
    if (outcome === "passed") at.passed++;
  }
  const first = middle(counted.flatMap(({ firstMs }) => firstMs ?? []));
  const ready = middle(counted.flatMap(({ readyMs }) => readyMs ?? []));
  const inTools = middle(counted.flatMap(({ toolMs }) => toolMs ?? []));
  const total = middle(counted.map(({ totalMs }) => totalMs));
  return {
    ...who,
    tasks,
    calls,
    wrongTool: sum("wrongTool"),
    wrongInput: sum("wrongInput"),
    stalls: sum("stalls"),
    steps: counted.length ? Math.round((sum("steps") / counted.length) * 10) / 10 : 0,
    ...(ready !== undefined && { readyMs: ready }),
    ...(inTools !== undefined && { toolMs: inTools }),
    ...(first !== undefined && { firstMs: first }),
    ...(total !== undefined && { totalMs: total }),
  };
}

const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "–";
const seconds = (ms: number | undefined) =>
  ms === undefined ? "–" : `${(ms / 1000).toFixed(1)} s`;
const cell = (text: string) => text.replace(/[|\r\n]/g, " ");

export const HEADINGS = [
  ...["Model", "Tasks passed", "Valid calls", "Wrong arguments", "Stalls", "Replies per task"],
  ...["Before the model", "In tools", "First words", "Whole task"],
];

export function row(one: Measurement): string[] {
  const all = Object.values(one.tasks);
  const passed = all.reduce((sum, { passed }) => sum + passed, 0);
  const runs = all.reduce((sum, { runs }) => sum + runs, 0);
  return [
    cell(`${one.engine}: ${one.label}${one.effort ? `, ${one.effort}` : ""}`),
    `${passed} of ${runs}`,
    share(one.calls - one.wrongTool - one.wrongInput, one.calls),
    share(one.wrongInput, one.calls),
    String(one.stalls),
    String(one.steps),
    seconds(one.readyMs),
    seconds(one.toolMs),
    seconds(one.firstMs),
    seconds(one.totalMs),
  ];
}

const table = (rows: string[][]) =>
  rows
    .toSpliced(
      1,
      0,
      (rows[0] ?? []).map(() => "---"),
    )
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");

/** docs/engines.md, made from the saved numbers and the tasks, so it cannot say anything else. */
export function document(all: Measurement[], tasks: Task[]): string {
  const measured = all.length
    ? `${table([[...HEADINGS, "Measured"], ...all.map((one) => [...row(one), `${one.date}, ${one.app}`])])}

The times are the middle values, on the computer that ran it. Stalls are turns that
ended before the work was done, or that said something was under way when nothing was.

## Tasks passed

${table([
  ["Task", ...all.map(({ engine, label }) => cell(`${engine}: ${label}`))],
  ...tasks.map(({ name }) => [
    name,
    ...all.map((one) => {
      const at = one.tasks[name];
      return at?.runs ? `${at.passed}/${at.runs}` : "–";
    }),
  ]),
])}`
    : "Nothing has been measured yet, so no model is claimed to work better than another.";
  return `# Engines

How well each model works with tools in RightThere. Made by \`pnpm conformance --save\`; do not edit it
by hand.

## Results

${measured}

## What each task shows

${table([["Task", "What it shows", "The owner says"], ...tasks.map(({ name, shows, say }) => [name, shows, cell(say)])])}

Each task runs through the real chat, prompt and approval gate with made-up tools. No real mail,
account or program is touched. The runner is in \`packages/server/test/conformance/\`.

## Images from tools

| Engine | How an image reaches the model | Checked with |
| --- | --- | --- |
| Claude Code | Inside the tool's result, over MCP | The real program (2.1.358) and a real model, Sonnet 5.6 |
| Codex | Inside the tool's result (\`inputImage\`) | The real program (0.180.0). GPT-5.6-Luna saw it on 31 December 2026. GPT-6-Luna did not and named a wrong colour, though it sees an attached image |
| Anthropic API | Inside the tool's result | A stand-in |
| OpenAI, Gemini, OpenRouter | In a message after the results, newest three only | A stand-in |
| Local models | Photos, when Ollama says that the model sees them; other servers do not say | A stand-in |

A model gets an image only when its provider says that it sees images. Any other gets the words and a
note that it cannot see it. The "image" task above is what proves it with a real model. A model that
failed it gets no images from tools and is not offered the screen, and neither is one that passed
less than 70 % of all tasks.
`;
}

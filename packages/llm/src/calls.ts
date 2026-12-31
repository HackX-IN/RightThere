import type { ToolResult, Tools } from "./engine.ts";

const MOST_AT_ONCE = 4;

/**
 * Runs what a model asked for in one go. Lookups beside each other run at the same time. Anything
 * else waits for what comes before it and is waited for, so its order stays what the model wrote.
 * Without an input the arguments could not be read, and nothing runs.
 */
export async function runCalls(
  tools: Tools,
  calls: { name: string; input: unknown }[],
  signal?: AbortSignal,
): Promise<ToolResult[]> {
  const run = async ({ name, input }: { name: string; input: unknown }): Promise<ToolResult> => {
    signal?.throwIfAborted();
    return input === undefined
      ? { text: "The arguments were not valid JSON. Nothing was done.", isError: true }
      : await tools.call(name, input);
  };
  const reads = calls.map(({ name, input }) => {
    const spec = tools.specs.find((one) => one.name === name);
    return typeof spec?.reads === "function" ? spec.reads(input) : spec?.reads === true;
  });
  const results: ToolResult[] = [];
  while (results.length < calls.length) {
    const from = results.length;
    let to = from + 1;
    while (reads[from] && reads[to] && to - from < MOST_AT_ONCE) to++;
    results.push(...(await Promise.all(calls.slice(from, to).map(run))));
  }
  return results;
}

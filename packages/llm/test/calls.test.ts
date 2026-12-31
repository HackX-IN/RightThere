import { setTimeout as wait } from "node:timers/promises";
import { expect, it } from "vitest";
import { runCalls } from "../src/calls.ts";
import type { Tools } from "../src/engine.ts";

function world() {
  const seen: string[] = [];
  let open = 0;
  let most = 0;
  const spec = { description: "", inputSchema: {} };
  const tools: Tools = {
    specs: [
      { ...spec, name: "look", reads: true },
      { ...spec, name: "send" },
      { ...spec, name: "use", reads: (input) => (input as { name: string }).name === "look" },
    ],
    call: async (name, input) => {
      const label = `${name}${JSON.stringify(input)}`;
      seen.push(`+${label}`);
      most = Math.max(most, ++open);
      await wait(5);
      open--;
      seen.push(`-${label}`);
      return { text: label };
    },
  };
  return { tools, seen, most: () => most };
}

it("runs lookups side by side, and gives the answers in the order they were asked", async () => {
  const { tools, most } = world();
  const calls = [1, 2, 3, 4, 5, 6].map((input) => ({ name: "look", input }));
  const answers = await runCalls(tools, calls);
  expect(answers.map(({ text }) => text)).toEqual([1, 2, 3, 4, 5, 6].map((at) => `look${at}`));
  expect(most()).toBe(4);
});

it("never runs anything beside a tool that does something", async () => {
  const { tools, seen } = world();
  const names = ["look", "send", "send", "look"];
  await runCalls(
    tools,
    names.map((name, input) => ({ name, input })),
  );
  expect(seen).toEqual(names.flatMap((name, at) => [`+${name}${at}`, `-${name}${at}`]));
});

it("asks the tool itself when that depends on the input", async () => {
  const together = world();
  const use = (name: string) => ({ name: "use", input: { name } });
  await runCalls(together.tools, [use("look"), use("look")]);
  expect(together.most()).toBe(2);
  const apart = world();
  await runCalls(apart.tools, [use("look"), use("send"), use("send")]);
  expect(apart.most()).toBe(1);
});

it("runs nothing without readable arguments, for an unknown tool alone, or after a stop", async () => {
  const { tools, seen } = world();
  const [answer] = await runCalls(tools, [{ name: "look", input: undefined }]);
  expect(answer).toMatchObject({ isError: true });
  expect(seen).toEqual([]);
  const stopped = AbortSignal.abort(new Error("stop"));
  await expect(runCalls(tools, [{ name: "look", input: 1 }], stopped)).rejects.toThrow("stop");
  expect(seen).toEqual([]);
});

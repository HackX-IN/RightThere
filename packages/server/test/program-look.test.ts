import { expect, it } from "vitest";
import { showProgram, unpinnedPackage } from "../src/program-look.ts";

it.each([
  ["npx", ["-y", "@acme/server@1.2.3"], undefined],
  ["npx", ["-y", "server@1.2.3-beta.1", "--port", "1"], undefined],
  ["uvx", ["server==0.4.1"], undefined],
  ["npx", ["-y", "@acme/server"], "@acme/server"],
  ["npx", ["server@latest"], "server@latest"],
  ["npx", ["server@1"], "server@1"],
  ["npx", ["server@^1.2.3"], "server@^1.2.3"],
  ["npx", ["--package=a@1.0.0", "-p", "b", "run"], "b"],
  ["npx", [], ""],
  ["node", ["server.js"], undefined],
] as const)("%s %j downloads without a version: %s", (command, args, expected) => {
  expect(unpinnedPackage(command, [...args])).toBe(expected);
});

it("shows the whole command, but no key", () => {
  const args = ["-y", "server@1.0.0", "--api-key", "abc", "--token=def", "two words"];
  const shown = showProgram("mine", { command: "npx", args, env: { API_KEY: "ghi" } });
  expect(shown).toEqual({
    name: "mine",
    command: 'API_KEY=[hidden] npx -y server@1.0.0 --api-key [hidden] --token=[hidden] "two words"',
  });
});

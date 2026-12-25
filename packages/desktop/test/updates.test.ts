import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { isNewer, Updates } from "../src/updates.ts";

const dir = mkdtempSync(join(tmpdir(), "rightthere-updates-"));
afterAll(() => rmSync(dir, { recursive: true }));

const DAY = 24 * 60 * 60 * 1000;

function setup(name: string, answer: () => Response) {
  const state = { now: 10 * DAY, on: true, asked: [] as [string, RequestInit | undefined][] };
  const make = () =>
    new Updates({
      file: join(dir, `${name}.json`),
      version: "0.1.0",
      enabled: () => state.on,
      now: () => state.now,
      fetch: async (address, init) => {
        state.asked.push([String(address), init]);
        return answer();
      },
    });
  return { state, make };
}

it("compares versions by number", () => {
  expect(isNewer("v0.10.0", "0.9.9")).toBe(true);
  expect(isNewer("v1.0.0", "1.0.0")).toBe(false);
  expect(isNewer("v0.9.0", "0.10.0")).toBe(false);
  expect(isNewer("nightly", "0.1.0")).toBe(false);
});

it("asks once a day, even after a restart, and sends nothing about the owner", async () => {
  const { state, make } = setup("daily", () => Response.json({ tag_name: "v0.2.0" }));
  const updates = make();
  expect(await updates.check()).toBe("v0.2.0");
  expect(updates.page()).toBe("https://github.com/HackX-IN/RightThere/releases/tag/v0.2.0");
  state.now += DAY - 1;
  expect(await make().check()).toBe("v0.2.0");
  expect(state.asked).toHaveLength(1);
  expect(state.asked[0]?.[0]).toBe(
    "https://api.github.com/repos/HackX-IN/RightThere/releases/latest",
  );
  expect(state.asked[0]?.[1]?.headers).toEqual({
    accept: "application/vnd.github+json",
    "user-agent": "RightThere",
  });
  state.now += 1;
  await updates.check();
  expect(state.asked).toHaveLength(2);
});

it("asks nobody when the owner turned it off", async () => {
  const { state, make } = setup("off", () => Response.json({ tag_name: "v9.0.0" }));
  state.on = false;
  const updates = make();
  expect(await updates.check()).toBeNull();
  expect(updates.page()).toBeNull();
  expect(state.asked).toHaveLength(0);
});

it.each([
  ["private", () => new Response("Not Found", { status: 404 })],
  ["huge", () => Response.json({ tag_name: "v9.0.0", body: "x".repeat(600_000) })],
  ["odd", () => Response.json({ tag_name: "../../evil" })],
  [
    "offline",
    (): Response => {
      throw new TypeError("fetch failed");
    },
  ],
])("says nothing when the answer is %s", async (name, answer) => {
  const { state, make } = setup(name, answer);
  const updates = make();
  expect(await updates.check()).toBeNull();
  expect(updates.page()).toBeNull();
  await updates.check();
  expect(state.asked).toHaveLength(1);
});

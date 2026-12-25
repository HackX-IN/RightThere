import { expect, it } from "vitest";
import { Restarts } from "../src/restarts.ts";

it("starts the server again three times, more slowly each time, and then asks", () => {
  const restarts = new Restarts();
  expect([0, 1000, 9000, 60_000].map((at) => restarts.next(at))).toEqual([
    500,
    5000,
    30_000,
    undefined,
  ]);
  expect(restarts.next(11 * 60_000)).toBeGreaterThan(0);
});

import { describe, expect, it } from "vitest";
import { dueLine } from "../src/due.ts";

describe("dueLine", () => {
  const now = new Date(2026, 0, 5, 9, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 0, day, hour, 0).getTime();

  it("says which day", () => {
    expect(dueLine({ title: "Brief", at: at(5, 18) }, now)).toMatch(/^“Brief” is due today at /);
    expect(dueLine({ title: "Brief", at: at(6, 8) }, now)).toMatch(/due tomorrow at /);
  });

  it("says when it is overdue", () => {
    expect(dueLine({ title: "Brief", at: at(5, 8) }, now)).toBe("“Brief” is due now.");
  });
});

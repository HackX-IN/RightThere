const DAY_MS = 86_400_000;
const NAMES = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
const iso = (day: number) => new Date(day).toISOString().slice(0, 10);
const named = (day: number) => `${iso(day)} (${NAMES[new Date(day).getUTCDay()]?.slice(0, 3)})`;

/**
 * What the everyday words for days mean today where the owner is, so that no model counts days.
 * Weeks start on Monday.
 */
export function dateWords(now: Date, timeZone: string): string {
  // Whole days are counted in UTC, where no day is 23 or 25 hours long.
  const [year = 0, month = 1, date = 1] = new Intl.DateTimeFormat("en-CA", { timeZone })
    .format(now)
    .split("-")
    .map(Number);
  const today = Date.UTC(year, month - 1, date);
  const weekday = new Date(today).getUTCDay();
  const monday = today - ((weekday + 6) % 7) * DAY_MS;
  const week = (offset: number) =>
    `${iso(monday + offset * 7 * DAY_MS)} to ${iso(monday + (offset * 7 + 6) * DAY_MS)}`;
  const months = (offset: number) =>
    `${iso(Date.UTC(year, month - 1 + offset, 1))} to ${iso(Date.UTC(year, month + offset, 0))}`;
  const coming = Array.from({ length: 7 }, (_, at) => named(today + (at + 1) * DAY_MS));
  return [
    `Dates, already worked out: today ${named(today)}, yesterday ${named(today - DAY_MS)}, tomorrow ${named(today + DAY_MS)}.`,
    `This week ${week(0)}, last week ${week(-1)}, next week ${week(1)}. This month ${months(0)}, last month ${months(-1)}, next month ${months(1)}.`,
    `Last 7 days from ${iso(today - 7 * DAY_MS)}, last 30 days from ${iso(today - 30 * DAY_MS)}. The coming days: ${coming.join(", ")}.`,
  ].join("\n");
}

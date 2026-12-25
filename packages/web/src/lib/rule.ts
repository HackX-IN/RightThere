import type { api } from "./api.ts";

type Rule = Awaited<ReturnType<typeof api.schedules.list>>[number]["rule"];

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WORKDAYS = [1, 2, 3, 4, 5];
/** The week starts on Monday, but Sunday is day 0. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function describeRule(rule: Rule): string {
  const last = "until" in rule ? rule.until : undefined;
  const to = last
    ? `, until ${new Date(`${last}T00:00`).toLocaleDateString([], { dateStyle: "medium" })}`
    : "";
  return `${howOften(rule)}${to}`;
}

function howOften(rule: Rule): string {
  if (rule.repeat === "hours") {
    return rule.every === 1 ? "Every hour" : `Every ${rule.every} hours`;
  }
  if (rule.repeat === "once") {
    const day = new Date(`${rule.date}T00:00`).toLocaleDateString([], { dateStyle: "medium" });
    return `${day} at ${rule.time}`;
  }
  if (rule.repeat === "monthly") return `Every month on day ${rule.day} at ${rule.time}`;
  const days = WEEK.filter((day) => rule.days.includes(day));
  const which =
    days.length === 7
      ? "Every day"
      : days.join() === WORKDAYS.join()
        ? "Every weekday"
        : days.map((day) => DAYS[day]).join(", ");
  return `${which} at ${rule.time}`;
}

export const nextText = (at: number) =>
  `Next ${new Date(at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}`;

/** A rule that a bot wrote, before anything has checked it. */
export function ruleText(value: unknown): string | undefined {
  try {
    const text = describeRule(value as Rule);
    return /undefined|NaN|Invalid/.test(text) || text.startsWith(" ") ? undefined : text;
  } catch {
    return undefined;
  }
}

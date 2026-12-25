const DAY = 24 * 60 * 60 * 1000;

function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

// Made once: `toLocaleTimeString` makes a new one for every row of a long list.
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, options);
const hours = format({ hour: "numeric", minute: "2-digit" });
const weekday = format({ weekday: "short" });
const date = format({ day: "numeric", month: "short" });
const fullDate = format({ weekday: "short", day: "numeric", month: "short" });

export const clock = (time: number) => hours.format(time);

/** Short, for the chat list: 14:05, Yesterday, Mon, 3 Dec. */
export function rosterTime(time: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return clock(time);
  if (days === 1) return "Yesterday";
  if (days < 7) return weekday.format(time);
  return date.format(time);
}

/** For the line between messages: Today 14:05. */
export function separatorTime(time: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return `Today ${clock(time)}`;
  if (days === 1) return `Yesterday ${clock(time)}`;
  return `${fullDate.format(time)}, ${clock(time)}`;
}

/** A new line starts the chat, a new day, or a pause of a quarter of an hour. */
export function needsSeparator(previous: number | undefined, time: number): boolean {
  return (
    previous === undefined ||
    time - previous > DAY / 96 ||
    startOfDay(previous) !== startOfDay(time)
  );
}

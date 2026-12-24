const DAY = 24 * 60 * 60 * 1000;

function startOfDay(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

export const clock = (time: number) =>
  new Date(time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Short, for the chat list: 14:05, Yesterday, Mon, 3 Dec. */
export function rosterTime(time: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return clock(time);
  if (days === 1) return "Yesterday";
  if (days < 7) return new Date(time).toLocaleDateString(undefined, { weekday: "short" });
  return new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** For the line between messages: Today 14:05. */
export function separatorTime(time: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY);
  if (days <= 0) return `Today ${clock(time)}`;
  if (days === 1) return `Yesterday ${clock(time)}`;
  const day = new Date(time).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${day}, ${clock(time)}`;
}

/** A new line starts the chat, a new day, or a pause of a quarter of an hour. */
export function needsSeparator(previous: number | undefined, time: number): boolean {
  return (
    previous === undefined ||
    time - previous > DAY / 96 ||
    startOfDay(previous) !== startOfDay(time)
  );
}

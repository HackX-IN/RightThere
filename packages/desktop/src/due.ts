/** "“Morning brief” is due today at 18:00." */
export function dueLine({ title, at }: { title: string; at: number }, now: number): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (at <= now) return `“${title}” is due now.`;
  const day = when.toDateString() === new Date(now).toDateString() ? "today" : "tomorrow";
  return `“${title}” is due ${day} at ${time}.`;
}

/** Bots named as `@Name`, in the order they appear. The longest matching name wins. */
export function findMentions<T extends { name: string }>(text: string, bots: T[]): T[] {
  const byLength = [...bots].sort((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  const found = new Set<T>();
  for (let i = lower.indexOf("@"); i >= 0; i = lower.indexOf("@", i + 1)) {
    if (i > 0 && /[\p{L}\p{N}_]/u.test(lower[i - 1] ?? "")) continue;
    const bot = byLength.find(({ name }) => {
      const end = i + 1 + name.length;
      return (
        lower.startsWith(name.toLowerCase(), i + 1) &&
        !/^[\p{L}\p{N}_]/u.test(lower.slice(end, end + 2))
      );
    });
    if (bot) found.add(bot);
  }
  // "Mia, find it. Leo, write it up." speaks to both, as it would between people.
  for (const bot of byLength) {
    const name = bot.name.toLowerCase();
    for (let i = lower.indexOf(name); i >= 0; i = lower.indexOf(name, i + 1)) {
      const starts = /(?:^|[.!?;:\n])\s*(?:hey |hi |and )?$/u.test(lower.slice(0, i));
      if (starts && /^\s?[,:]/u.test(lower.slice(i + name.length))) found.add(bot);
    }
  }
  return [...found];
}

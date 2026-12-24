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
  return [...found];
}

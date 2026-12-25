/**
 * The key of a shortcut. On a Russian, Greek or Arabic keyboard the letter keys give letters of that
 * alphabet, so there the place of the key counts.
 */
export function shortcutKey({ key, code }: { key: string; code: string }): string {
  const [, letter] = /^Key([A-Z])$/.exec(code) ?? [];
  return (letter && key.charCodeAt(0) > 0x24f ? letter : key).toLowerCase();
}

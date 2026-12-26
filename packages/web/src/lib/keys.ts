/**
 * The key of a shortcut. On a Russian, Greek or Arabic keyboard the letter keys give letters of that
 * alphabet, so there the place of the key counts.
 */
export function shortcutKey({ key, code }: { key: string; code: string }): string {
  const [, letter] = /^Key([A-Z])$/.exec(code) ?? [];
  return (letter && key.charCodeAt(0) > 0x24f ? letter : key).toLowerCase();
}

/** Which keyboard the owner has, also when the page comes from a server on another system. */
export const mac = typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

/** The key of our shortcuts. On a Mac, Ctrl stays with text editing, such as Ctrl+K in a field. */
export const hasMod = (event: { ctrlKey: boolean; metaKey: boolean }) =>
  mac ? event.metaKey : event.ctrlKey;

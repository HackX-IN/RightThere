import { useEffect, useState } from "react";

/** Copies a text, and says so for a moment. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  /** Given as HTML too, a table becomes cells in a spreadsheet. */
  const copy = (text: string, html?: string) =>
    void write(text, html).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return [copied, copy] as const;
}

async function write(text: string, html?: string): Promise<void> {
  if (html === undefined || !("ClipboardItem" in window))
    return navigator.clipboard.writeText(text);
  const blob = (type: string, content: string) => new Blob([content], { type });
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/plain": blob("text/plain", text),
      "text/html": blob("text/html", html),
    }),
  ]);
}

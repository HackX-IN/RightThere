const HEARD = /<outside-\w+ from="meeting transcript">\n([\s\S]*?)\n<\/outside-/;

/**
 * The request for notes is written for the model. The owner sees only who said what.
 * A transcript that cannot be read is shown as it was sent.
 */
export function MeetingAsk({ text }: { text: string }) {
  const lines = (HEARD.exec(text)?.[1] ?? "")
    .split("\n")
    .filter((line) => line.trim())
    .map((line, at) => {
      const [, from = "", said = line] = /^([^:]{1,60}): (.*)$/.exec(line) ?? [];
      return { at, from, said };
    });
  return (
    <details>
      <summary className="cursor-pointer rounded-md font-medium outline-none focus-visible:ring-2 focus-visible:ring-current">
        Meeting notes, please{lines.length > 0 ? ` · ${lines.length} lines heard` : ""}
      </summary>
      {lines.length > 0 ? (
        <ol className="mt-2.5 max-h-80 space-y-2 overflow-y-auto text-body-sm">
          {lines.map(({ at, from, said }) => (
            <li key={at} className="grid grid-cols-[4.5rem_1fr] gap-2">
              <span className="truncate font-semibold opacity-70">{from}</span>
              <span dir="auto" className="min-w-0 wrap-anywhere">
                {said}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt-2 text-body-sm">{text}</div>
      )}
    </details>
  );
}

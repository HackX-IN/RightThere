import { Brain, ChevronDown } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { api, errorText, type Message, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";

type Memory = Message["memories"][number];

/** More than this many fold into one line. */
const SHOWN = 2;

/** What a bot noted while it wrote this message, so nothing is remembered behind the owner's back. */
export function Remembered({
  memories,
  onOpenMemory,
}: {
  memories: Memory[];
  onOpenMemory: () => void;
}) {
  const noted = memories.filter(({ state }) => state !== "full");
  const missed = memories.length - noted.length;
  if (memories.length === 0) return null;
  const lines = (
    <ul className="space-y-0.5">
      {noted.map((memory, index) => (
        <Noted key={memory.id ?? index} memory={memory} />
      ))}
    </ul>
  );
  return (
    <div className="mt-1.5 max-w-[35rem] space-y-0.5 px-1 text-label text-ink-secondary">
      {noted.length > SHOWN ? (
        <details className="group/noted">
          <summary className="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1.5 rounded-md outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
            <Brain aria-hidden="true" className="size-3.5 shrink-0" />
            {summary(noted)}
            <ChevronDown
              aria-hidden="true"
              className="size-3 shrink-0 group-open/noted:rotate-180"
            />
          </summary>
          {lines}
        </details>
      ) : noted.length > 0 ? (
        lines
      ) : null}
      {missed > 0 ? (
        <Line>
          {missed === 1 ? "Not saved" : `${missed} things not saved`}, memory is full.{" "}
          <Button
            variant="link"
            className="h-auto rounded-sm p-0 text-label"
            onClick={onOpenMemory}
          >
            Make room
          </Button>
        </Line>
      ) : null}
    </div>
  );
}

function summary(noted: Memory[]): string {
  const saved = noted.filter(({ state }) => state === "saved").length;
  if (saved === 0) return `Removed ${noted.length} things from memory`;
  return `Saved ${saved} ${saved === 1 ? "thing" : "things"} to memory`;
}

function Noted({ memory: { id, text, state } }: { memory: Memory }) {
  const line = useRef<HTMLLIElement>(null);
  const undo = useSave(
    (memoryId: string) => api.memories.delete({ id: memoryId }),
    // The button is gone then. The line stands in its place and says what happened.
    () => line.current?.focus(),
  );
  return (
    <li
      ref={line}
      tabIndex={-1}
      className="rounded-md outline-none focus-visible:outline-2 focus-visible:outline-focus"
    >
      <Line>
        {state === "removed" ? (
          "Removed from memory"
        ) : (
          <>
            Saved to memory: <span dir="auto">{text}</span>{" "}
            {id ? (
              <Button
                variant="link"
                className="h-auto rounded-sm p-0 text-label"
                aria-label={`Undo, forget: ${text}`}
                disabled={undo.isPending}
                onClick={() => undo.mutate(id)}
              >
                Undo
              </Button>
            ) : null}
          </>
        )}
        {undo.isError ? (
          <span role="alert" className="ms-1.5 text-danger">
            {errorText(undo.error, "Could not remove it.")}
          </span>
        ) : null}
      </Line>
    </li>
  );
}

/** The icon stays on the first line when the text wraps. */
function Line({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-1.5 py-1">
      <Brain aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <p className="min-w-0 wrap-anywhere">{children}</p>
    </div>
  );
}

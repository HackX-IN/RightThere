import { ChevronDown, Phone } from "lucide-react";
import { useId, useState } from "react";
import type { Message } from "../lib/api.ts";
import { clock } from "../lib/time.ts";
import { Actions } from "./actions.tsx";

/** A longer silence than this was the end of one call and the start of the next. */
const NEW_CALL_MS = 5 * 60_000;

/** Puts everything that was said in one call together. Other messages stay alone. */
export function byCall(messages: Message[]): Message[][] {
  const groups: Message[][] = [];
  for (const message of messages) {
    const group = groups.at(-1);
    const before = group?.at(-1);
    const same =
      message.via === "call" &&
      before?.via === "call" &&
      message.createdAt - before.createdAt < NEW_CALL_MS;
    if (group && same) group.push(message);
    else groups.push([message]);
  }
  return groups;
}

/** From the first word to the last. */
export function callLength(messages: Message[]): string {
  const from = messages[0]?.createdAt ?? 0;
  const seconds = Math.max(1, Math.round(((messages.at(-1)?.createdAt ?? from) - from) / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds} sec`;
  if (minutes < 60) return `${minutes} min ${seconds % 60} sec`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** One call in the chat: how long it was, and what was said when the owner opens it. */
export function CallCard({ messages }: { messages: Message[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [first] = messages;
  if (!first) return null;
  const going = messages.some(({ status }) => status === "queued" || status === "running");
  const said = messages.filter(({ text }) => text);
  return (
    <div className="mt-5 flex animate-msg-in flex-col items-start">
      <section
        aria-label="Voice call"
        className="w-full max-w-[23rem] overflow-hidden rounded-[18px] bg-bubble text-ink"
      >
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center gap-3 px-3.5 py-3 text-start outline-none hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-success/15 text-success">
            <Phone aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-medium">Voice call</span>
            <span className="block text-body-sm text-ink-secondary tabular-nums">
              {going ? "In progress" : callLength(messages)}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-ink-tertiary transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
        {open ? (
          <ol
            id={id}
            aria-label="What was said"
            className="max-h-80 space-y-2.5 overflow-y-auto border-t-[0.5px] border-edge px-3.5 py-3 text-body-sm"
          >
            {said.map((message) => (
              <li key={message.id} dir="auto">
                <span className="font-medium">
                  {message.author === "owner" ? "You" : message.authorName}
                </span>
                <span className="block whitespace-pre-wrap text-ink-secondary wrap-anywhere">
                  {message.text}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      {messages.map((message) => (
        <Actions key={message.id} message={message} />
      ))}
      <p className="mt-1 px-1 text-label text-ink-tertiary tabular-nums">
        <time dateTime={new Date(first.createdAt).toISOString()}>{clock(first.createdAt)}</time>
      </p>
    </div>
  );
}

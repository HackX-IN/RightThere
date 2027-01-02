import { Check, ChevronDown, Loader, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BotAvatar, type Look } from "../bots/avatar.tsx";
import type { Message } from "../lib/api.ts";
import { cn } from "../lib/utils.ts";
import { useWork, type WorkStep } from "../work/work.ts";
import { deed } from "./actions.tsx";

/** After this long without a step, the wait is worth a word. */
const LONG_S = 8;
const VERY_LONG_S = 30;
/** Seconds are shown once the owner could wonder whether anything is happening. */
const COUNT_FROM_S = 5;

/** Words of a reply come in quick succession. After this pause the bot is at something else. */
const PAUSE_S = 2;

/**
 * What a bot is doing while its reply is not finished: the step it is really on, or that it is
 * thinking or waiting its turn. Nothing here is invented. Pressed, it shows every step so far.
 */
export function Progress({
  message,
  look,
  named,
  written,
}: {
  message: Message;
  look: Look;
  /** The bot's name and face are already above. */
  named: boolean;
  /** The words of the reply that are on the screen. */
  written: string;
}) {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const all = useWork(message.threadId).data;
  const steps = useMemo(
    () => all?.filter((one) => one.messageId === message.id) ?? [],
    [all, message.id],
  );
  const running = steps.findLast(({ status }) => status === "running");
  // Since the last thing the owner could see happen: a word, or a step that began or ended.
  const [seen, setSeen] = useState({ written, steps, at: since });
  if (seen.written !== written || seen.steps !== steps) setSeen({ written, steps, at: now });
  const seconds = Math.floor((now - since) / 1000);
  const still = Math.floor((now - seen.at) / 1000);
  if (written && !running && still < PAUSE_S) return null;

  const name = message.authorName;
  let words = `${name} is thinking…`;
  if (running) words = `${capital(deed(running.source, running.tool, running.input))}…`;
  else if (message.status === "queued") words = `${name} is waiting for its turn…`;
  else if (still >= VERY_LONG_S) words = `${name} is still on it, this one is taking a while…`;
  else if (steps.length > 0) words = `${name} is working out the next step…`;
  else if (still >= LONG_S) words = `${name} is still thinking…`;
  const count = `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;

  return (
    <div className="max-w-full py-1">
      <div className="flex items-center gap-2.5">
        {named || written ? null : <BotAvatar look={look} size={32} mood="thinking" />}
        <span role="status" className="shimmer min-w-0 truncate text-body">
          {words}
        </span>
        {seconds >= COUNT_FROM_S ? (
          // Not read aloud: a count that changes every second would never let go of a screen reader.
          <span aria-hidden="true" className="text-label text-ink-tertiary tabular-nums">
            {seconds}s
          </span>
        ) : null}
        {steps.length > 0 ? (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setOpen(!isOpen)}
            className="flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-label text-ink-secondary outline-none hover:bg-ink/[0.05] focus-visible:outline-2 focus-visible:outline-focus"
          >
            {count}
            <ChevronDown
              aria-hidden="true"
              className={cn("size-3.5 transition-transform", isOpen && "rotate-180")}
            />
          </button>
        ) : null}
      </div>
      {isOpen && steps.length > 0 ? (
        <ol className="mt-1 max-h-52 space-y-1 overflow-y-auto ps-1 text-body-sm text-ink-secondary">
          {steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2">
              <StepMark status={step.status} />
              <span className="min-w-0 truncate">
                {capital(deed(step.source, step.tool, step.input))}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function StepMark({ status }: { status: WorkStep["status"] }) {
  if (status === "done") {
    return <Check role="img" aria-label="Done" className="size-3.5 shrink-0 text-success" />;
  }
  if (status === "running") {
    return (
      <Loader role="img" aria-label="Now" className="size-3.5 shrink-0 animate-spin opacity-70" />
    );
  }
  return <X role="img" aria-label="Did not work" className="size-3.5 shrink-0 text-danger" />;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

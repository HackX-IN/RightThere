import { useEffect, useState } from "react";
import { BotAvatar, type Look } from "../bots/avatar.tsx";
import type { Message } from "../lib/api.ts";
import { useWork } from "../work/work.ts";
import { deed } from "./actions.tsx";

/** After this long without a step, the wait is worth a word. */
const LONG_S = 8;
const VERY_LONG_S = 30;
/** Seconds are shown once the owner could wonder whether anything is happening. */
const COUNT_FROM_S = 5;

/**
 * What a bot is doing while its reply is not there yet: the step it is really on, or that it is
 * thinking or waiting its turn. Nothing here is invented.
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
  /** Words of the reply are on the screen, so only a step is worth saying. */
  written: boolean;
}) {
  const [since] = useState(() => Date.now());
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [since]);
  const steps = useWork(message.threadId).data?.filter((one) => one.messageId === message.id) ?? [];
  const running = steps.findLast(({ status }) => status === "running");
  if (written && !running) return null;

  const name = message.authorName;
  let words = `${name} is thinking…`;
  if (running) words = `${capital(deed(running.source, running.tool, running.input))}…`;
  else if (message.status === "queued") words = `${name} is waiting for its turn…`;
  else if (steps.length > 0) words = `${name} is reading what came back…`;
  else if (seconds >= VERY_LONG_S) words = `${name} is still on it, this one is taking a while…`;
  else if (seconds >= LONG_S) words = `${name} is still thinking…`;

  return (
    <div role="status" className="flex items-center gap-2.5 py-1">
      {named || written ? null : <BotAvatar look={look} size={32} mood="thinking" />}
      <span className="min-w-0 truncate text-body text-ink-secondary">{words}</span>
      {seconds >= COUNT_FROM_S ? (
        // Not read aloud: a count that changes every second would never let go of a screen reader.
        <span aria-hidden="true" className="text-label text-ink-tertiary tabular-nums">
          {seconds}s
        </span>
      ) : null}
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

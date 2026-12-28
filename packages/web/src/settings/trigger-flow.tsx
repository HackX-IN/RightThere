import {
  ArrowUp,
  Check,
  ChevronDown,
  CircleAlert,
  Filter,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import type { Bot } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { type Kind, SOURCES, type Trigger } from "./trigger-kinds.ts";

/** How far one box of a flow is in the run that is shown. */
export type Progress = "running" | "done" | "failed" | undefined;

export function KindLogo({ kind, className }: { kind: Kind; className?: string }) {
  const { logo, icon } = SOURCES[kind];
  return <AppLogo id={logo} {...(icon && { fallback: icon })} {...(className && { className })} />;
}

type Run = { step: number; status: string | null } | null | undefined;

/** Where the bot at `index` is in a run. Those after it have not begun. */
export function progressOf(run: Run, index: number): Progress {
  if (!run || index > run.step) return undefined;
  if (index < run.step) return "done";
  if (run.status === "queued" || run.status === "running") return "running";
  return run.status === "done" ? "done" : "failed";
}
export const isLiveRun = (run: Run) => run?.status === "queued" || run?.status === "running";

/** A whole workflow in one line: what starts it, what it lets through, and who works. */
export function FlowStrip({ trigger, bots }: { trigger: Trigger; bots: Bot[] }) {
  const { last } = trigger;
  const live = trigger.on && isLiveRun(last);
  const ids = [trigger.botId, ...trigger.steps.map(({ botId }) => botId)];
  const line = (on: boolean) => (
    <span aria-hidden="true" data-live={on} className="flow-line-across" />
  );
  return (
    <span className="flex items-center">
      <KindLogo kind={trigger.kind} />
      {trigger.only ? (
        <>
          {line(live && last?.step === 0)}
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-warning/12 text-warning">
            <Filter aria-hidden="true" className="size-3.5" />
          </span>
        </>
      ) : null}
      {ids.map((id, index) => {
        const bot = bots.find((one) => one.id === id);
        const at = live && last?.step === index;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a bot can have two places in a flow.
          <Fragment key={index}>
            {line(at)}
            {bot ? (
              <BotAvatar
                look={readLook(bot.avatar, bot.id)}
                size={34}
                mood={at ? "writing" : "idle"}
              />
            ) : (
              <CircleAlert aria-label="A deleted bot" className="size-5 text-danger" />
            )}
          </Fragment>
        );
      })}
    </span>
  );
}

const MARKS = {
  running: { Icon: LoaderCircle, look: "bg-blue text-white [&>svg]:animate-spin", text: "Working" },
  done: { Icon: Check, look: "bg-success text-white dark:text-black", text: "Done" },
  failed: { Icon: X, look: "bg-danger-fill text-white", text: "Stopped" },
};

/** One box of the flow. It shows what it does, and opens to be changed. */
export function FlowNode({
  icon,
  title,
  summary,
  missing,
  progress,
  open,
  onToggle,
  onUp,
  onRemove,
  children,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  /** What is still needed, said once the owner tried to save. */
  missing?: string | false;
  progress?: Progress;
  open: boolean;
  onToggle: () => void;
  onUp?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}) {
  const mark = progress && MARKS[progress];
  return (
    <section
      aria-label={title}
      data-open={open}
      data-progress={progress}
      data-missing={Boolean(missing)}
      className="flow-node"
    >
      <div className="flex items-center gap-1 pe-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3.5 py-3 text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span className="relative shrink-0">
            {icon}
            {mark ? (
              <span
                role="img"
                aria-label={mark.text}
                className={`absolute -end-1.5 -bottom-1 grid size-4 place-items-center rounded-full ring-2 ring-menu ${mark.look} [&>svg]:size-2.5`}
              >
                <mark.Icon strokeWidth={3} />
              </span>
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-medium">{title}</span>
            <span
              className={`text-body-sm ${open ? "block truncate" : "line-clamp-2"} ${missing ? "text-danger" : "text-ink-secondary"}`}
            >
              {missing || summary}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-ink-tertiary transition-transform duration-[120ms] motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
        {onUp ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Move up" onClick={onUp}>
            <ArrowUp />
          </Button>
        ) : null}
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${title}`}
            onClick={onRemove}
          >
            <X />
          </Button>
        ) : null}
      </div>
      {open ? <div className="space-y-5 border-edge border-t-[0.5px] p-4">{children}</div> : null}
    </section>
  );
}

/** The line from one box to the next, with room to put another box into it. */
export function FlowLink({
  add,
  live = false,
  end = false,
  onAdd,
}: {
  add?: string | undefined;
  live?: boolean;
  /** Nothing comes after it. */
  end?: boolean;
  onAdd?: () => void;
}) {
  const line = <span aria-hidden="true" data-live={live} className="flow-line" />;
  return (
    <div className="flex flex-col items-center">
      {line}
      {add ? (
        <>
          <button type="button" onClick={onAdd} className="flow-add">
            <Plus aria-hidden="true" strokeWidth={2.4} /> {add}
          </button>
          {end ? null : line}
        </>
      ) : null}
    </div>
  );
}

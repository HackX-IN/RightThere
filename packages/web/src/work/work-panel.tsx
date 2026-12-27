import {
  CalendarClock,
  ChevronDown,
  FolderGit2,
  Globe,
  type LucideIcon,
  MousePointerClick,
  Plug,
  SquareTerminal,
  Video,
} from "lucide-react";
import { useState } from "react";
import { readLook } from "../bots/avatar.tsx";
import { deed, Input } from "../chat/actions.tsx";
import type { Bot } from "../lib/api.ts";
import { PanelHeader } from "../shell/panel-header.tsx";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { BrowserView } from "./browser-view.tsx";
import { useWork, type WorkStep } from "./work.ts";

const ICONS: Record<string, LucideIcon> = {
  browser: Globe,
  code: SquareTerminal,
  apps: MousePointerClick,
  schedules: CalendarClock,
  meetings: Video,
  projects: FolderGit2,
};
const STATES = {
  running: { text: "Working on it", dot: "bg-blue animate-pulse" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Did not work", dot: "bg-danger" },
  unknown: { text: "May have happened", dot: "bg-warning" },
};

/** The first words of what the step is about, such as a search or an address. */
function about({ source, input, result }: WorkStep): string {
  // The bot names a link by its mark on the page, which says nothing to a person.
  const [, address] = (source === "browser" && /^Address: (\S+)/.exec(result)) || [];
  if (address) return address.replace(/^https?:\/\/(www\.)?/, "");
  if ("ref" in input) return "";
  const text = Object.values(input).find((value) => typeof value === "string" && value.trim());
  return typeof text === "string" ? (text.trim().split("\n")[0] ?? "") : "";
}

function Step({ step, named }: { step: WorkStep; named: boolean }) {
  const Icon = ICONS[step.source] ?? Plug;
  const state = STATES[step.status];
  const detail = about(step);
  const isCode = step.source === "code";
  return (
    <details open={isCode && step.status === "running" ? true : undefined} className="group/step">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-2 py-1.5 outline-none hover:bg-ink/[0.045] focus-visible:outline-2 focus-visible:outline-focus">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink/[0.06] text-ink-secondary">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm font-medium text-ink first-letter:uppercase">
            {named ? `${step.bot}: ` : ""}
            {deed(step.source, step.tool)}
          </span>
          {detail ? (
            <span className="block truncate text-label text-ink-secondary" dir="auto">
              {detail}
            </span>
          ) : null}
        </span>
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${state.dot}`} />
        <span className="sr-only">{state.text}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 text-ink-tertiary group-open/step:rotate-180"
        />
      </summary>
      <div className="mt-1 mb-2 space-y-3 rounded-xl bg-ink/[0.045] px-3 py-2.5 text-body-sm">
        <Input input={step.input} />
        {step.result ? (
          <div>
            <p className="text-ink-tertiary">result</p>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words" dir="auto">
              {step.result}
            </p>
          </div>
        ) : null}
      </div>
    </details>
  );
}

/** What the bots of a chat are doing, beside the chat. */
export function WorkPanel({
  threadId,
  members,
  askedBrowser,
  onClose,
}: {
  threadId: string;
  members: Bot[];
  /** The bot whose browser the owner asked for. */
  askedBrowser: string | null;
  onClose: () => void;
}) {
  const steps = useWork(threadId).data ?? [];
  const [opened, setOpened] = useState(false);
  const used = steps.findLast(({ source }) => source === "browser")?.botId;
  const [first] = members;
  const shown =
    members.find(({ id }) => id === (askedBrowser ?? used)) ?? (opened ? first : undefined);
  const running = steps.some(({ status }) => status === "running");
  const searching = steps.some(
    ({ source, tool, status }) => source === "browser" && tool === "search" && status === "running",
  );
  const open = first ? (
    <Button variant="secondary" size="sm" onClick={() => setOpened(true)}>
      <Globe />
      Open {first.name}'s browser
    </Button>
  ) : null;
  return (
    <>
      <PanelHeader title={running ? "Working on it" : "Live work"} onClose={onClose} />
      {shown ? (
        <BrowserView
          key={shown.id}
          bot={shown}
          searching={searching}
          start={askedBrowser === shown.id || opened}
        />
      ) : null}
      {steps.length > 0 ? (
        <ul className="mt-4 -mx-2" aria-label="Steps">
          {steps.toReversed().map((step) => (
            <li key={step.id}>
              <Step step={step} named={members.length > 1} />
            </li>
          ))}
        </ul>
      ) : shown ? null : (
        <EmptyState
          className="pt-[18dvh]"
          look={readLook(first?.avatar ?? "", first?.id ?? "")}
          icon={Globe}
          title="Watch the work happen"
          action={open}
        >
          Searches, web pages and code show here live. You can take over the browser at any time.
        </EmptyState>
      )}
      {!shown && steps.length > 0 ? (
        <div className="mt-4 grid justify-items-center">{open}</div>
      ) : null}
    </>
  );
}

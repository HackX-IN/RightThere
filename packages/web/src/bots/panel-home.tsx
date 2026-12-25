// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Globe, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useWaiting } from "../chat/actions.tsx";
import { LinkQuestions, OutsideLink } from "../chat/outside-link.tsx";
import { api, type Bot, type Thread, useSave, useThreads, useTools } from "../lib/api.ts";
import { describeRule, nextText } from "../lib/rule.ts";
import { rosterTime } from "../lib/time.ts";
import { SourceLogo, sourceLabel } from "../settings/source-look.tsx";
import { Button } from "../ui/button.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Switch } from "../ui/switch.tsx";

const FEW = 4;

function Card({
  title,
  add,
  children,
}: {
  title: string;
  add?: { label: string; run: () => void };
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="mb-1.5 flex min-h-7 items-center justify-between ps-4 pe-1.5">
        <SectionHeading variant="label">{title}</SectionHeading>
        {add ? (
          <IconTooltip label={add.label}>
            <Button variant="ghost" size="icon-sm" aria-label={add.label} onClick={add.run}>
              <Plus />
            </Button>
          </IconTooltip>
        ) : null}
      </div>
      <div className="settings-card rounded-xl bg-menu p-1.5">{children}</div>
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="px-2.5 py-2 text-body-sm text-ink-secondary">{children}</p>
);

/** The first few, and the rest when asked for. */
function useFew<Item>(items: Item[]): { shown: Item[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const more = items.length - FEW;
  const button = (
    <button
      type="button"
      onClick={() => setAll(!all)}
      className="h-8 rounded-lg px-2.5 text-body-sm text-ink-secondary outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
    >
      {all ? "Show fewer" : `Show ${more} more`}
    </button>
  );
  return { shown: all ? items : items.slice(0, FEW), more: more > 0 ? button : null };
}

const row =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start outline-none hover:bg-ink/[0.045] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/** What belongs to this chat and this bot, at a glance. */
export function PanelHome(props: {
  bot: Bot;
  thread: Thread;
  onOpen: (threadId: string) => void;
  onNewChat: () => void;
  onOpenTools: () => void;
  onOpenSchedules: () => void;
  onOpenWork: () => void;
}) {
  const { bot, thread } = props;
  const waiting = useWaiting(thread.id);
  const about = useQuery({
    // Changes with every message, and "messages" is read again then.
    queryKey: ["messages", thread.id, "about"],
    queryFn: () => api.threads.about({ id: thread.id }),
  });
  return (
    <>
      {waiting.length > 0 ? (
        <p className="settings-card rounded-xl bg-menu px-4 py-3 text-body-sm">
          <span className="font-medium">
            {waiting.length === 1 ? "One action waits" : `${waiting.length} actions wait`} for you.
          </span>{" "}
          Answer above the message box.
        </p>
      ) : null}
      {about.data ? <Context about={about.data} /> : null}
      <Chats {...props} />
      <Schedules botId={bot.id} onAdd={props.onOpenSchedules} />
      {about.data ? <Sources pages={about.data.sources} /> : null}
      <Apps botId={bot.id} onAdd={props.onOpenTools} />
      <Card title="Browser">
        <button type="button" onClick={props.onOpenWork} className={row}>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink/[0.06] text-ink-secondary">
            <Globe aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body">{bot.name}'s browser</span>
            <span className="block text-body-sm text-ink-secondary">
              Watch it work, or sign in to a site
            </span>
          </span>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-tertiary" />
        </button>
      </Card>
    </>
  );
}

type About = Awaited<ReturnType<typeof api.threads.about>>;
const short = new Intl.NumberFormat([], { notation: "compact", maximumFractionDigits: 1 });

function Context({ about }: { about: About }) {
  const share = Math.min(1, about.chars / about.limit);
  const percent = Math.round(share * 100);
  return (
    <Card title="Context">
      <div className="px-2.5 py-2">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-body">{percent}% used</span>
          <span className="text-body-sm text-ink-secondary tabular-nums">
            {about.messages} {about.messages === 1 ? "message" : "messages"}
          </span>
        </div>
        <meter className="sr-only" aria-label="Context used" min={0} max={100} value={percent} />
        <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]">
          <div
            className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${share > 0.85 ? "bg-warning" : "bg-ink"}`}
            style={{ width: `${Math.max(percent, about.chars ? 2 : 0)}%` }}
          />
        </div>
        <p className="mt-2 text-body-sm text-pretty text-ink-secondary">
          {about.summedUp
            ? "Older messages are summed up. The summary is under Memory."
            : "At 100% the oldest messages are summed up, so nothing gets lost."}
          {about.lastRead ? ` The last reply read ${short.format(about.lastRead)} tokens.` : ""}
        </p>
      </div>
    </Card>
  );
}

function Chats({
  bot,
  thread,
  onOpen,
  onNewChat,
}: {
  bot: Bot;
  thread: Thread;
  onOpen: (threadId: string) => void;
  onNewChat: () => void;
}) {
  const threads = useThreads().data ?? [];
  const own = threads.filter(({ kind, botIds }) => kind === "direct" && botIds[0] === bot.id);
  const { shown, more } = useFew(own);
  return (
    <Card title="Conversations" add={{ label: `New chat with ${bot.name}`, run: onNewChat }}>
      {shown.map((chat) => (
        <button
          key={chat.id}
          type="button"
          aria-current={chat.id === thread.id ? "true" : undefined}
          onClick={() => onOpen(chat.id)}
          className={`${row} ${chat.id === thread.id ? "bg-ink/[0.06]" : ""}`}
        >
          <span dir="auto" className="min-w-0 flex-1 truncate text-body">
            {chat.title === bot.name ? "First chat" : chat.title}
          </span>
          <span className="shrink-0 text-label text-ink-tertiary tabular-nums">
            {rosterTime(chat.updatedAt)}
          </span>
        </button>
      ))}
      {more}
    </Card>
  );
}

function Schedules({ botId, onAdd }: { botId: string; onAdd: () => void }) {
  const schedules = useQuery({ queryKey: ["schedules"], queryFn: () => api.schedules.list() });
  const setOn = useSave((next: { id: string; on: boolean }) => api.schedules.setOn(next));
  const { shown, more } = useFew((schedules.data ?? []).filter((one) => one.botId === botId));
  return (
    <Card title="Schedules" add={{ label: "Add a schedule", run: onAdd }}>
      {shown.map((schedule) => (
        <div key={schedule.id} className="flex items-center gap-2.5 px-2.5 py-2">
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-body">
              {schedule.title}
            </span>
            <span className="block text-body-sm text-ink-secondary">
              {describeRule(schedule.rule)}
              {schedule.nextAt ? ` · ${nextText(schedule.nextAt)}` : " · Off"}
            </span>
          </span>
          <Switch
            aria-label={`${schedule.title} is on`}
            checked={schedule.nextAt !== null}
            disabled={setOn.isPending}
            onCheckedChange={(on) => setOn.mutate({ id: schedule.id, on })}
          />
        </div>
      ))}
      {shown.length === 0 ? <Quiet>Just ask: “Every weekday at 8, sum up my inbox.”</Quiet> : null}
      {more}
    </Card>
  );
}

function Sources({ pages }: { pages: About["sources"] }) {
  const { shown, more } = useFew(pages);
  if (pages.length === 0) return null;
  return (
    <Card title="Sources">
      <LinkQuestions>
        {shown.map(({ url, title }) => (
          <div key={url} className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5">
            <Globe aria-hidden="true" className="size-4 shrink-0 text-ink-tertiary" />
            <span className="min-w-0 flex-1">
              <span
                dir="auto"
                className="block truncate text-body-sm [&_a]:hover:underline [&_svg]:hidden"
              >
                <OutsideLink href={url}>{title}</OutsideLink>
              </span>
              <span className="block truncate text-label text-ink-tertiary">
                {new URL(url).host.replace(/^www\./, "")}
              </span>
            </span>
          </div>
        ))}
      </LinkQuestions>
      {more}
    </Card>
  );
}

function Apps({ botId, onAdd }: { botId: string; onAdd: () => void }) {
  const sources = useTools().data ?? [];
  const own = sources.filter(
    ({ kind, botIds, tools }) => kind !== "builtin" && tools.length > 0 && botIds.includes(botId),
  );
  return (
    <Card title="Apps" add={{ label: "Connect an app", run: onAdd }}>
      {own.length === 0 ? (
        <Quiet>Connect Gmail, your calendar and more with one click.</Quiet>
      ) : (
        <ul className="flex flex-wrap gap-2 px-2.5 py-2">
          {own.map((source) => (
            <li
              key={source.id}
              className="flex items-center gap-1.5 rounded-full bg-ink/[0.05] py-1 ps-1 pe-3 text-body-sm"
            >
              <SourceLogo source={source} className="size-6 rounded-full [&_svg]:size-3.5" />
              {sourceLabel(source)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesColumn, Coins, Flame, type LucideIcon, MessageSquare } from "lucide-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, useBots } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";

const SPANS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
] as const;

const short = new Intl.NumberFormat([], { notation: "compact", maximumFractionDigits: 1 });

export function Usage() {
  const id = useId();
  const [days, setDays] = useState<(typeof SPANS)[number]["value"]>("30");
  const bots = useBots();
  const usage = useQuery({
    queryKey: ["usage", days],
    queryFn: () => api.usage.get({ days: Number(days), offset: new Date().getTimezoneOffset() }),
    placeholderData: (before) => before,
  });
  const { byDay = [], bots: rows = [] } = usage.data ?? {};
  const replies = rows.reduce((sum, bot) => sum + bot.replies, 0);
  const tokens = rows.reduce((sum, bot) => sum + bot.tokens, 0);
  const most = Math.max(1, ...byDay);
  const dayName = (index: number) =>
    new Date(Date.now() - (byDay.length - 1 - index) * 86_400_000).toLocaleDateString([], {
      day: "numeric",
      month: "short",
    });
  return (
    <>
      <SettingsGroup>
        <SettingsRow
          label="Time"
          labelFor={id}
          control={
            <OptionSelect
              id={id}
              className="w-40"
              value={days}
              options={SPANS}
              onValueChange={setDays}
            />
          }
        />
      </SettingsGroup>
      {usage.isError && !usage.data ? (
        <SettingsCard>
          <div role="alert" className="grid justify-items-center gap-3 py-8 text-body">
            Could not count the replies.
            <Button variant="outline" size="sm" onClick={() => void usage.refetch()}>
              Try again
            </Button>
          </div>
        </SettingsCard>
      ) : usage.data && replies === 0 ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "bear", color: "#19c2a5" }}
            icon={ChartNoAxesColumn}
            title="Nothing to count yet"
          >
            Replies of your bots appear here, by day and by bot.
          </EmptyState>
        </SettingsCard>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <Figure icon={MessageSquare} label="Replies" value={short.format(replies)} />
            <Figure icon={Coins} label="Tokens" value={short.format(tokens)} />
            <Figure icon={Flame} label="Busiest day" value={short.format(most)} />
          </div>
          <SettingsCard>
            <div className="text-body-sm text-ink-secondary">Replies by day</div>
            <DayChart counts={byDay} most={most} dayName={dayName} />
          </SettingsCard>
          <SettingsGroup title="By bot">
            {rows.map((row) => {
              const bot = bots.data?.find(({ id: botId }) => botId === row.id);
              return (
                <SettingsRow
                  key={row.id}
                  label={
                    <span className="flex items-center gap-2">
                      {bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={26} /> : null}
                      <span className="min-w-0 break-words">{bot?.name ?? row.name}</span>
                    </span>
                  }
                  control={
                    <span className="text-body-sm text-ink-secondary tabular-nums">
                      {row.replies} {row.replies === 1 ? "reply" : "replies"} ·{" "}
                      {short.format(row.tokens)} tokens
                    </span>
                  }
                >
                  <div aria-hidden="true" className="mt-2 h-1 rounded-full bg-ink/[0.07]">
                    <div
                      className="h-full rounded-full bg-blue"
                      style={{ width: `${tokens ? Math.max(1, (row.tokens / tokens) * 100) : 0}%` }}
                    />
                  </div>
                </SettingsRow>
              );
            })}
          </SettingsGroup>
        </>
      )}
      <p className="px-4 text-body-sm text-ink-secondary">
        Counted on this computer. Your plan's own limits are at the provider.
      </p>
    </>
  );
}

function DayChart({
  counts,
  most,
  dayName,
}: {
  counts: number[];
  most: number;
  dayName: (index: number) => string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const bars = useRef<(HTMLButtonElement | null)[]>([]);
  const said = (index: number) => {
    const count = counts[index] ?? 0;
    return `${dayName(index)}: ${count} ${count === 1 ? "reply" : "replies"}`;
  };
  // One stop for the keyboard; the arrows move from day to day.
  const move = (event: KeyboardEvent, index: number) => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: counts.length - 1 }[
      event.key
    ];
    if (next === undefined) return;
    event.preventDefault();
    bars.current[Math.min(counts.length - 1, Math.max(0, next))]?.focus();
  };
  const middle = at === null ? 0 : ((at + 0.5) / counts.length) * 100;
  return (
    <>
      <fieldset className="relative mt-3 pt-9" onPointerLeave={() => setAt(null)}>
        <legend className="sr-only">Replies by day. The busiest day had {most}.</legend>
        {at === null ? null : (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-0 z-10 rounded-lg bg-ink px-2.5 py-1 text-label font-medium whitespace-nowrap text-app shadow-md"
            // Kept inside the chart: at its ends the label leans inwards.
            style={{ left: `${middle}%`, transform: `translateX(-${middle}%)` }}
          >
            {said(at)}
          </div>
        )}
        <div className="relative flex h-32 items-end gap-[2px]">
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 border-edge border-t border-dashed"
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 border-edge border-t border-dashed"
          />
          {counts.map((count, index) => (
            <button
              key={dayName(index)}
              ref={(bar) => {
                bars.current[index] = bar;
              }}
              type="button"
              aria-label={said(index)}
              tabIndex={index === (at ?? counts.length - 1) ? 0 : -1}
              onPointerEnter={() => setAt(index)}
              onFocus={() => setAt(index)}
              onBlur={() => setAt(null)}
              onKeyDown={(event) => move(event, index)}
              className="relative flex h-full min-w-0 flex-1 items-end rounded-t-[3px] outline-none hover:bg-ink/[0.05] focus-visible:bg-ink/[0.1]"
            >
              <span
                className={`w-full rounded-t-[3px] transition-[height,opacity] duration-200 ${count ? "bg-blue" : "bg-ink/10"} ${at !== null && at !== index ? "opacity-45" : ""}`}
                style={{ height: count ? `${Math.max(4, (count / most) * 100)}%` : "2px" }}
              />
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-1.5 flex justify-between text-label text-ink-tertiary">
        <span>{counts.length ? dayName(0) : ""}</span>
        <span>Today</span>
      </div>
    </>
  );
}

function Figure({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <SettingsCard>
      <div className="flex items-center gap-2 text-body-sm text-ink-secondary">
        <Icon aria-hidden="true" className="size-4" />
        {label}
      </div>
      <div className="mt-1 text-display font-semibold tabular-nums">{value}</div>
    </SettingsCard>
  );
}

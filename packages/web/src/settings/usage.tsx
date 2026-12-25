import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesColumn } from "lucide-react";
import { useId, useState } from "react";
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
          <SettingsCard>
            <div className="flex gap-8">
              <Figure label="Replies" value={short.format(replies)} />
              <Figure label="Tokens" value={short.format(tokens)} />
            </div>
            <div
              role="img"
              aria-label={`Replies by day. The busiest day had ${most}.`}
              className="mt-5 flex h-28 items-end gap-[2px]"
            >
              {byDay.map((count, index) => (
                <span
                  key={dayName(index)}
                  title={`${dayName(index)}: ${count} ${count === 1 ? "reply" : "replies"}`}
                  className="group flex h-full min-w-0 flex-1 items-end"
                >
                  <span
                    className={`w-full rounded-t-[3px] transition-[height,background-color] duration-200 ${count ? "bg-blue group-hover:bg-blue/80" : "bg-ink/10"}`}
                    style={{ height: count ? `${Math.max(4, (count / most) * 100)}%` : "2px" }}
                  />
                </span>
              ))}
            </div>
            <div className="mt-1.5 flex justify-between text-label text-ink-tertiary">
              <span>{byDay.length ? dayName(0) : ""}</span>
              <span>Today</span>
            </div>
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
                />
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

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-body-sm text-ink-secondary">{label}</div>
      <div className="text-display font-semibold tabular-nums">{value}</div>
    </div>
  );
}

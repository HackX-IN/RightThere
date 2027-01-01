import { useInfiniteQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { deed, Input, readable } from "../chat/actions.tsx";
import { api } from "../lib/api.ts";
import { separatorTime } from "../lib/time.ts";
import { Button } from "../ui/button.tsx";
import { Loader } from "../ui/loader.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";

type Entry = Awaited<ReturnType<typeof api.audit.list>>[number];

const DECISIONS: Record<Entry["decision"], string> = {
  allowed: "Allowed",
  auto: "Auto allowed it",
  asked: "Asked you",
  approved: "You approved",
  declined: "You declined",
  blocked: "Refused",
};
const RESULTS: Record<Entry["result"], { text: string; dot: string } | null> = {
  none: null,
  started: { text: "Running", dot: "bg-blue" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Failed", dot: "bg-danger" },
  unknown: { text: "May have happened", dot: "bg-warning" },
};

const decided = ({ decision, by }: Entry) => {
  if (decision === "allowed" && /^owner, .*(for this task|the window)$/.test(by)) {
    return "You allowed it for this task";
  }
  if (by === "owner, who gave the link") return "You gave the link";
  return `${DECISIONS[decision]}${/^owner, (in|by) /.test(by) ? by.slice("owner,".length) : ""}`;
};

export function ActivityLog({ of = "" }: { of?: string }) {
  const log = useInfiniteQuery({
    queryKey: ["audit"],
    queryFn: ({ pageParam }) => api.audit.list(pageParam ? { before: pageParam } : {}),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.length < 100 ? undefined : page.at(-1)?.id),
    staleTime: 0,
  });
  const entries = log.data?.pages.flat() ?? [];
  const [only, setOnly] = useState(of);
  const names = [...new Set(entries.map((entry) => entry.bot))];
  const shown = only ? entries.filter((entry) => entry.bot === only) : entries;
  if (log.isPending) return <Loader className="my-10" />;
  if (entries.length === 0) {
    return (
      <SettingsCard>
        <EmptyState
          look={{ kind: "dragon", color: "#8f6bff" }}
          icon={ShieldCheck}
          title={log.isError ? "Could not load the activity" : "Nothing has happened yet"}
        >
          When a bot uses a tool, you see here what it asked for, who allowed it and how it ended.
        </EmptyState>
      </SettingsCard>
    );
  }
  return (
    <>
      {names.length > 1 ? (
        <fieldset className="mb-3 flex flex-wrap gap-2">
          <legend className="sr-only">Show the activity of</legend>
          {["", ...names].map((name) => (
            <Button
              key={name}
              size="sm"
              variant={only === name ? "default" : "outline"}
              aria-pressed={only === name}
              onClick={() => setOnly(name)}
            >
              {name || "All bots"}
            </Button>
          ))}
        </fieldset>
      ) : null}
      <SettingsGroup as="ul">
        {shown.map((entry) => {
          const result = RESULTS[entry.result];
          return (
            <li key={entry.id}>
              <SettingsRow
                label={`${entry.bot}: ${deed(entry.source, entry.tool)}`}
                description={
                  <>
                    {`${readable(entry.source).replace(/^./, (letter) => letter.toUpperCase())} · ${decided(entry)} · ${separatorTime(entry.at)}`}
                    {entry.words ? (
                      <span dir="auto" className="block wrap-anywhere text-ink">
                        {entry.words}
                      </span>
                    ) : null}
                    {entry.shown ? (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-label">What you were shown</summary>
                        <div className="mt-1.5 text-body-sm text-ink">
                          <Input input={entry.shown} />
                          <p className="mt-1.5 font-mono text-label text-ink-tertiary wrap-anywhere">
                            SHA-256 {entry.hash}
                          </p>
                        </div>
                      </details>
                    ) : null}
                  </>
                }
                control={
                  result ? (
                    <span className="flex items-center gap-2 text-body-sm text-ink-secondary">
                      <span aria-hidden="true" className={`size-2 rounded-full ${result.dot}`} />
                      {result.text}
                    </span>
                  ) : null
                }
              />
            </li>
          );
        })}
      </SettingsGroup>
      {log.hasNextPage ? (
        <Button
          variant="outline"
          className="mx-auto flex"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          Show older
        </Button>
      ) : null}
    </>
  );
}

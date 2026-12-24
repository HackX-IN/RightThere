import { useInfiniteQuery } from "@tanstack/react-query";
import { readable } from "../chat/actions.tsx";
import { api } from "../lib/api.ts";
import { separatorTime } from "../lib/time.ts";
import { Button } from "../ui/button.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

type Entry = Awaited<ReturnType<typeof api.audit.list>>[number];

const DECISIONS: Record<Entry["decision"], string> = {
  allowed: "Allowed by your rule",
  asked: "Asked you",
  approved: "You approved",
  declined: "You declined",
  blocked: "Blocked",
};
const RESULTS: Record<Entry["result"], { text: string; dot: string } | null> = {
  none: null,
  started: { text: "Running", dot: "bg-blue" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Failed", dot: "bg-danger" },
  unknown: { text: "May have happened", dot: "bg-warning" },
};

export function ActivityLog() {
  const log = useInfiniteQuery({
    queryKey: ["audit"],
    queryFn: ({ pageParam }) => api.audit.list(pageParam ? { before: pageParam } : {}),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.length < 100 ? undefined : page.at(-1)?.id),
    staleTime: 0,
  });
  const entries = log.data?.pages.flat() ?? [];
  if (log.isPending) return <Spinner className="mx-auto my-10 size-5 text-ink-secondary" />;
  return (
    <>
      <SettingsGroup as="ul">
        {entries.map((entry) => {
          const result = RESULTS[entry.result];
          return (
            <li key={entry.id}>
              <SettingsRow
                label={`${entry.bot}: ${readable(entry.tool)}`}
                description={`${entry.source} · ${DECISIONS[entry.decision]} · ${separatorTime(entry.at)}`}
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
        {entries.length === 0 ? (
          <li>
            <SettingsRow
              label={
                <span className="text-ink-secondary">
                  {log.isError ? "Could not load the activity." : "Nothing yet"}
                </span>
              }
            />
          </li>
        ) : null}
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

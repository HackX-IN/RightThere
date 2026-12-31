import { useQuery } from "@tanstack/react-query";
import { readable } from "../chat/actions.tsx";
import { api } from "../lib/api.ts";
import { clock } from "../lib/time.ts";
import { SettingsCard, SettingsGroup } from "./rows.tsx";

type Times = Awaited<ReturnType<typeof api.diagnostics.speed>>[number];

const seconds = (ms: number | undefined) =>
  ms === undefined ? "–" : `${(ms / 1000).toFixed(1)} s`;
const middle = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) / 2)];

/** Tools can run side by side, so their times are not simply added. */
function inTools({ tools }: Times): number {
  let end = 0;
  let sum = 0;
  for (const { fromMs, ms = 0 } of tools.toSorted((a, b) => a.fromMs - b.fromMs)) {
    sum += Math.max(0, fromMs + ms - Math.max(end, fromMs));
    end = Math.max(end, fromMs + ms);
  }
  return sum;
}

/** What replies spent their time on since the app started. */
export function Speed() {
  const times = useQuery({
    queryKey: ["speed"],
    queryFn: () => api.diagnostics.speed(),
    staleTime: 0,
  });
  const all = times.data ?? [];
  const models = Map.groupBy(all, ({ engine, model }) => `${engine}: ${model}`);
  return (
    <SettingsGroup title="Speed">
      {all.length === 0 ? (
        <SettingsCard>
          <p className="p-4 text-body-sm text-ink-secondary">
            {times.isError ? "Could not load this." : "No replies since the app started."}
          </p>
        </SettingsCard>
      ) : (
        <div className="space-y-3 p-4 text-body-sm">
          {[...models].map(([model, replies]) => (
            <p key={model} className="wrap-anywhere">
              <span className="font-medium">{model}</span>{" "}
              <span className="text-ink-secondary">
                usually writes its first words after{" "}
                {seconds(middle(replies.flatMap(({ firstMs }) => firstMs ?? [])))} ({replies.length}{" "}
                {replies.length === 1 ? "reply" : "replies"}).
              </span>
            </p>
          ))}
          {all.some(({ engine }) => engine === "local") ? (
            <p className="text-ink-secondary">
              A model on this computer reads the whole chat before its first word. Without a
              graphics card that takes longer the longer the chat is. A new chat or a smaller model
              is faster.
            </p>
          ) : null}
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-start text-label tabular-nums">
              <thead className="text-ink-secondary">
                <tr>
                  {["Reply", "Waited", "Getting ready", "First words", "Tools", "Whole reply"].map(
                    (name) => (
                      <th key={name} scope="col" className="py-1.5 pe-3 text-start font-medium">
                        {name}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {all.map((one) => (
                  <tr key={`${one.messageId} ${one.at}`} className="border-t border-border">
                    <th scope="row" className="py-1.5 pe-3 text-start font-normal">
                      {one.bot}, {clock(one.at)}
                    </th>
                    <td className="pe-3">{seconds(one.waitedMs)}</td>
                    <td className="pe-3">{seconds(one.readyMs)}</td>
                    <td className="pe-3">{seconds(one.firstMs)}</td>
                    <td
                      className="pe-3"
                      title={one.tools
                        .map(({ name, ms }) => `${readable(name)}: ${seconds(ms)}`)
                        .join("\n")}
                    >
                      {one.tools.length ? `${seconds(inTools(one))} (${one.tools.length})` : "–"}
                    </td>
                    <td>{seconds(one.totalMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-ink-secondary">
            Counted from when the reply began. Kept until the app closes, and never sent.
          </p>
        </div>
      )}
    </SettingsGroup>
  );
}

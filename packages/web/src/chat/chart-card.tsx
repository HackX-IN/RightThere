import { memo, useMemo } from "react";
import { chartRows, parseChart } from "../lib/chart-data.ts";
import { Chart } from "./chart.tsx";
import { CodeCard, CopyIcon } from "./code-card.tsx";
import { tableCopy } from "./table-card.tsx";
import { useCopy } from "./use-copy.ts";

/** A chart in the words of a message. What cannot be drawn is shown as it was written. */
export const ChartCard = memo(function ChartCard({
  source,
  unfinished,
}: {
  source: string;
  unfinished: boolean;
}) {
  const data = useMemo(() => (unfinished ? null : parseChart(source)), [source, unfinished]);
  const [copied, copy] = useCopy();
  if (unfinished) {
    return (
      <div className="rich-card chart-card">
        <div className="grid aspect-[5/3] place-items-center text-body-sm text-ink-secondary">
          Drawing a chart…
        </div>
      </div>
    );
  }
  if (!data) return <CodeCard source={source} language="json" />;
  const [head = [], ...body] = chartRows(data);
  return (
    <div className="rich-card chart-card">
      <div className="flex min-h-7 items-center gap-2 ps-4 pe-2 pt-2.5 pb-1 text-body font-medium">
        <span className="min-w-0">{data.title}</span>
        <CopyIcon
          copied={copied}
          label="Copy numbers"
          onCopy={() => copy(...tableCopy([head, ...body]))}
        />
      </div>
      <div className="px-4 pb-4">
        <Chart data={data} title={data.title ?? "Chart"} />
      </div>
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              {head.map((cell, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat.
                <th key={index} scope="col">
                  {cell || "Name"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat.
              <tr key={at}>
                {row.map((cell, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat.
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});

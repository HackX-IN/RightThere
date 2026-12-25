import { type ReactNode, useCallback, useState } from "react";
import { axisTicks, type ChartData } from "../lib/chart-data.ts";

const FULL = { left: 52, right: 12, top: 12, bottom: 32 };
/** In a small preview the shape says enough. */
const BARE = { left: 2, right: 2, top: 4, bottom: 4 };
/** A longer name below the chart is cut. */
const MAX_LABEL = 12;
const color = (index: number) => `var(--series-${index + 1})`;
const full = (value: number) => value.toLocaleString();
const short = (value: number) =>
  value.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 });

// Labels may repeat, so their place is part of the key.
const keyed = (labels: string[]) =>
  labels.map((label, index) => ({ label, index, key: `${index}-${label}` }));

/** Drawn at its real size, so that the words in it stay as large as the words around it. */
function useWidth() {
  const [width, setWidth] = useState(640);
  const ref = useCallback((box: HTMLElement | null) => {
    if (!box) return;
    const measure = () => box.clientWidth > 0 && setWidth(box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [width, ref] as const;
}

interface Props {
  data: ChartData;
  title: string;
  /** Only the shape, without words, for a preview. */
  bare?: boolean;
}

export function Chart(props: Props) {
  return props.data.type === "pie" ? <Pie {...props} /> : <Plot {...props} />;
}

function Legend({ items }: { items: { name: string; index: number; detail?: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-body-sm text-muted-foreground">
      {items.map(({ name, index, detail }) => (
        <li key={index} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: color(index) }} />
          {name}
          {detail ? <span className="text-foreground tabular-nums">{detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Tip({ x, title, children }: { x: number; title: string; children: ReactNode }) {
  const side = x > 0.5 ? { right: `${(1 - x) * 100 + 2}%` } : { left: `${x * 100 + 2}%` };
  return (
    <div
      className="pointer-events-none absolute top-3 z-10 rounded-lg border border-border bg-popover px-3 py-2 text-body-sm shadow-md"
      style={side}
    >
      <div className="mb-1 font-medium">{title}</div>
      {children}
    </div>
  );
}

function Plot({ data, title, bare }: Props) {
  const [W, box] = useWidth();
  const H = bare ? 104 : Math.round(Math.min(320, Math.max(200, W / 2)));
  const BOX = bare ? BARE : FULL;
  const { type, labels, series } = data;
  const [hover, setHover] = useState<number | null>(null);
  const points = keyed(labels);
  const drawn = series.map((item, index) => ({ ...item, index, key: `${index}-${item.name}` }));
  const ticks = axisTicks(series.flatMap(({ values }) => values));
  const [low = 0, high = 1] = [ticks[0], ticks.at(-1)];
  const y = (value: number) =>
    BOX.top + ((high - value) / (high - low)) * (H - BOX.top - BOX.bottom);
  const band = (W - BOX.left - BOX.right) / labels.length;
  const centre = (index: number) => BOX.left + band * (index + 0.5);
  const longest = Math.max(...labels.map((label) => Math.min(label.length, MAX_LABEL)));
  const every = Math.ceil((longest * 6.5 + 8) / band);
  const bar = Math.min(28, (band * 0.72 - 2 * (series.length - 1)) / series.length);
  const group = bar * series.length + 2 * (series.length - 1);
  return (
    <div className="space-y-4">
      {series.length > 1 && !bare ? (
        <Legend items={series.map(({ name }, index) => ({ name, index }))} />
      ) : null}
      <div ref={box} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="block w-full">
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={BOX.left}
                x2={W - BOX.right}
                y1={y(tick)}
                y2={y(tick)}
                stroke={tick === 0 ? "var(--input)" : "var(--border)"}
              />
              {bare ? null : (
                <text
                  x={BOX.left - 8}
                  y={y(tick) + 4}
                  textAnchor="end"
                  fontSize="12"
                  fill="var(--muted-foreground)"
                >
                  {short(tick)}
                </text>
              )}
            </g>
          ))}
          {points.map(({ label, index, key }) =>
            !bare && index % every === 0 ? (
              <text
                key={key}
                x={centre(index)}
                y={H - 10}
                textAnchor="middle"
                fontSize="12"
                fill="var(--muted-foreground)"
              >
                {label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label}
              </text>
            ) : null,
          )}
          {hover !== null && type === "line" ? (
            <line
              x1={centre(hover)}
              x2={centre(hover)}
              y1={BOX.top}
              y2={H - BOX.bottom}
              stroke="var(--input)"
            />
          ) : null}
          {drawn.map(({ key, index, values }) =>
            type === "bar" ? (
              <g key={key} fill={color(index)}>
                {values.map((value, at) => (
                  <path
                    key={points[at]?.key}
                    opacity={hover === null || hover === at ? 1 : 0.45}
                    d={barPath(centre(at) - group / 2 + index * (bar + 2), bar, y(0), y(value))}
                  />
                ))}
              </g>
            ) : (
              <g key={key}>
                <polyline
                  points={values.map((value, at) => `${centre(at)},${y(value)}`).join(" ")}
                  fill="none"
                  stroke={color(index)}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {values.map((value, at) =>
                  hover === at || values.length === 1 ? (
                    <circle
                      key={points[at]?.key}
                      cx={centre(at)}
                      cy={y(value)}
                      r="5"
                      fill={color(index)}
                      stroke="var(--dialog)"
                      strokeWidth="2"
                    />
                  ) : null,
                )}
              </g>
            ),
          )}
          {points.map(({ index, key }) => (
            <rect
              key={key}
              x={BOX.left + band * index}
              y={BOX.top}
              width={band}
              height={H - BOX.top - BOX.bottom}
              fill="transparent"
              onPointerEnter={() => setHover(index)}
              onPointerLeave={() => setHover(null)}
            />
          ))}
        </svg>
        {hover !== null ? (
          <Tip x={centre(hover) / W} title={labels[hover] ?? ""}>
            {series.map(({ name, values }, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, and their order is fixed.
                key={`${index}-${name}`}
                className="flex items-center gap-1.5 text-muted-foreground"
              >
                <span className="size-2 rounded-[2px]" style={{ background: color(index) }} />
                {name}
                <span className="ms-auto ps-3 text-foreground tabular-nums">
                  {full(values[hover] ?? 0)}
                </span>
              </div>
            ))}
          </Tip>
        ) : null}
      </div>
    </div>
  );
}

/** Rounded only at the end that shows the value. */
function barPath(x: number, width: number, base: number, end: number): string {
  const size = Math.abs(base - end);
  const r = Math.min(4, size, width / 2);
  const s = end < base ? 1 : -1;
  return `M${x} ${base}V${end + r * s}Q${x} ${end} ${x + r} ${end}H${x + width - r}Q${x + width} ${end} ${x + width} ${end + r * s}V${base}Z`;
}

function Pie({ data, title, bare }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const values = data.series[0]?.values ?? [];
  const total = values.reduce((sum, value) => sum + value, 0);
  const sorted = data.labels
    .map((name, at) => ({ name, value: values[at] ?? 0 }))
    .sort((a, b) => b.value - a.value);
  const rest = sorted.slice(5);
  const slices =
    rest.length > 1
      ? [
          ...sorted.slice(0, 5),
          { name: "Other", value: rest.reduce((sum, { value }) => sum + value, 0) },
        ]
      : sorted;
  let from = 0;
  const arcs = slices.map(({ value }) => {
    const start = from;
    from += value / total;
    return { start, size: value / total };
  });
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      <svg
        viewBox="0 0 200 200"
        role="img"
        aria-label={title}
        className={`-rotate-90 ${bare ? "w-26" : "w-52"}`}
      >
        {arcs.map(({ start, size }, index) => (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, and their order is fixed.
            key={`${index}-${slices[index]?.name}`}
            cx="100"
            cy="100"
            r="70"
            fill="none"
            stroke={color(index)}
            strokeWidth="44"
            pathLength="1"
            strokeDasharray={`${Math.max(size - (slices.length > 1 ? 0.005 : 0), 0.001)} 1`}
            strokeDashoffset={-start}
            opacity={hover === null || hover === index ? 1 : 0.45}
            onPointerEnter={() => setHover(index)}
            onPointerLeave={() => setHover(null)}
          />
        ))}
      </svg>
      <ul className={bare ? "hidden" : "space-y-2 text-body-sm"}>
        {slices.map(({ name, value }, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat, and their order is fixed.
            key={`${index}-${name}`}
            className={`flex items-center gap-2 ${hover === null || hover === index ? "" : "opacity-50"}`}
          >
            <span className="size-2.5 rounded-[3px]" style={{ background: color(index) }} />
            <span className="text-muted-foreground">{name}</span>
            <span className="ms-auto ps-4 tabular-nums">
              {full(value)} ({Math.round((value / total) * 100)}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

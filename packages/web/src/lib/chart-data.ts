export interface ChartData {
  title?: string;
  type: "bar" | "line" | "pie";
  labels: string[];
  series: { name: string; values: number[] }[];
}

const MAX_POINTS = 200;
export const MAX_SERIES = 8;

/** Charts are written by a bot, so nothing about them is taken for granted. Null when unusable. */
export function parseChart(text: string): ChartData | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { title, type, labels, series } = data as Record<string, unknown>;
  if (type !== "bar" && type !== "line" && type !== "pie") return null;
  if (!Array.isArray(labels) || !Array.isArray(series)) return null;
  if (labels.length === 0 || labels.length > MAX_POINTS) return null;
  if (series.length === 0 || series.length > MAX_SERIES) return null;
  // An object made to look like a label would throw while the chart is drawn.
  const named = (value: unknown) => typeof value === "string" || typeof value === "number";
  if (!labels.every(named)) return null;
  const clean: ChartData["series"] = [];
  for (const [index, item] of series.entries()) {
    const { name, values } = (item ?? {}) as Record<string, unknown>;
    if (name != null && !named(name)) return null;
    if (!Array.isArray(values) || values.length !== labels.length) return null;
    if (!values.every((value) => Number.isFinite(value))) return null;
    clean.push({ name: String(name ?? `Series ${index + 1}`), values: values as number[] });
  }
  if (type === "pie") {
    const values = clean[0]?.values ?? [];
    if (clean.length > 1 || values.some((value) => value < 0)) return null;
    if (values.every((value) => value === 0)) return null;
  }
  return {
    ...(typeof title === "string" && title.trim() && { title: title.trim().slice(0, 120) }),
    type,
    labels: labels.map(String),
    series: clean,
  };
}

/** Round axis steps that cover every value and zero. */
export function axisTicks(values: number[]): number[] {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((size) => size * power >= rough) ?? 10) * power;
  const first = Math.floor(low / step);
  const count = Math.ceil(high / step) - first;
  return Array.from({ length: Math.max(count, 1) + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
}

/** The same numbers in rows, for those who read or copy them. */
export const chartRows = ({ labels, series }: ChartData): string[][] => [
  ["", ...series.map(({ name }) => name)],
  ...labels.map((label, index) => [label, ...series.map(({ values }) => String(values[index]))]),
];

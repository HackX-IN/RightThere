/** Claude Code's own short names, which always mean the newest model of each family. */
export const MODELS = [
  { value: "haiku", label: "Haiku, fastest" },
  { value: "sonnet", label: "Sonnet, balanced" },
  { value: "opus", label: "Opus, most capable" },
] as const;

export const DEFAULT_MODEL = "sonnet";

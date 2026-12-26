import type { LucideIcon } from "lucide-react";
import { IconTooltip } from "../ui/icon-tooltip.tsx";

/** Icon, name and kind: how files and artifacts look everywhere in the chat. */
export function CardFace({
  icon: Icon,
  name,
  detail,
  tone = "bg-ink/[0.06] text-ink-secondary",
}: {
  icon: LucideIcon;
  name: string;
  detail: string;
  tone?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${tone}`}>
        <Icon aria-hidden="true" size={19} strokeWidth={1.75} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-body font-medium text-ink">{name}</span>
        <span className="block truncate text-label text-ink-secondary">{detail}</span>
      </span>
    </span>
  );
}

export function FileCard({
  label,
  onClick,
  ...face
}: Parameters<typeof CardFace>[0] & { label: string; onClick: () => void }) {
  return (
    <IconTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className="press block w-fit max-w-full min-w-52 rounded-xl bg-app p-2.5 pe-4 text-start inset-ring-[0.5px] inset-ring-ink/15 outline-none hover:bg-[color-mix(in_srgb,var(--app),var(--ink)_4%)] focus-visible:outline-2 focus-visible:outline-focus sm:max-w-80"
      >
        <CardFace {...face} />
      </button>
    </IconTooltip>
  );
}

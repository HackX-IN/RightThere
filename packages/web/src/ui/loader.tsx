import { BotAvatar, type Look } from "../bots/avatar.tsx";
import { cn } from "../lib/utils.ts";
import { useKitLabels } from "./kit-labels.tsx";

const FACE: Look = { kind: "sprout", color: "#19c2a5" };

/**
 * Waiting for a screen or a part of one. It shows itself after a moment, so that what arrives at
 * once does not flash. Buttons and rows keep the small spinner.
 */
export function Loader({ label, className }: { label?: string; className?: string }) {
  const { loading } = useKitLabels();
  return (
    <div
      role="status"
      aria-label={label ?? loading}
      className={cn("loader flex flex-col items-center gap-3", className)}
    >
      <div className="loader-float">
        <BotAvatar look={FACE} size={56} mood="thinking" />
      </div>
      <span aria-hidden="true" className="loader-shadow" />
      <span aria-hidden="true" className="loader-dots flex gap-1">
        <i />
        <i />
        <i />
      </span>
      {label ? <span className="text-body-sm text-ink-secondary">{label}</span> : null}
    </div>
  );
}

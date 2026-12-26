// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { AudioLines, Info, X } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BotAvatar, type Look } from "../bots/avatar.tsx";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";

/** What a bot joins and what a call looks like: the whole window, with one tile for each side. */
export const STAGE =
  "fixed inset-0 z-50 flex min-h-0 animate-stage flex-col overflow-hidden bg-app px-3 text-ink outline-none sm:px-5";
export const STAGE_HEADER = "drag flex h-14 shrink-0 items-center gap-3 sm:h-16";
export const STAGE_TITLE =
  "min-w-0 truncate text-heading3 font-semibold tracking-[-0.01em] sm:text-heading2";
export const STAGE_ASIDE =
  "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl bg-panel p-4 max-sm:h-[45%] sm:w-[clamp(288px,25vw,380px)] sm:shrink-0 xl:p-5";
export const STAGE_CONTROL = "shrink-0 gap-2 rounded-full px-4 max-[820px]:px-3";
export const PRESSED = "border-transparent bg-ink text-app hover:bg-ink hover:opacity-90";

export function Elapsed({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - from) / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  return (
    <span
      role="timer"
      aria-label="Time so far"
      className="shrink-0 text-body-sm font-medium text-ink-secondary tabular-nums"
    >
      {hours ? `${hours}:` : ""}
      {two(Math.floor(seconds / 60) % 60)}:{two(seconds % 60)}
    </span>
  );
}

export function Tile({
  color,
  name,
  active,
  status,
  children,
}: {
  color: string;
  name: ReactNode;
  active: boolean;
  status?: ReactNode;
  children: ReactNode;
}) {
  const strong = color.startsWith("#");
  const style: CSSProperties = {
    background: `radial-gradient(ellipse at 50% 46%, color-mix(in srgb, ${color} ${strong ? 18 : 7}%, var(--panel)), color-mix(in srgb, ${color} ${strong ? 7 : 3}%, var(--panel)))`,
  };
  return (
    <li
      style={style}
      className={cn(
        "relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-xl transition-shadow duration-150",
        active ? "inset-ring-2 inset-ring-success" : "inset-ring inset-ring-ink/[0.07]",
      )}
    >
      <div className="flex -translate-y-1 items-center justify-center">{children}</div>
      <div className="absolute inset-x-0 bottom-0 flex min-w-0 items-center justify-between gap-2 p-4">
        <bdi className="flex min-w-0 items-center gap-2 truncate text-body font-medium">{name}</bdi>
        <span
          className={cn(
            "flex min-w-0 shrink-0 items-center gap-1.5 text-body-sm text-ink-secondary",
            active && "font-medium text-ink",
          )}
        >
          {status}
        </span>
      </div>
    </li>
  );
}

/** Five bars that follow the owner's voice. */
export function LevelMeter({ level }: { level: number }) {
  return (
    <span aria-hidden="true" className="flex h-4 items-center gap-[2px]">
      {[0.5, 0.8, 1, 0.7, 0.45].map((weight) => (
        <span
          key={weight}
          className="w-[3px] rounded-full bg-success transition-[height] duration-100"
          style={{ height: `${Math.round(3 + level * weight * 13)}px` }}
        />
      ))}
    </span>
  );
}

export interface Spoken {
  key: string | number;
  name: string;
  look?: Look | undefined;
  at: number;
  text: string;
}

export function Transcript({
  lines,
  empty,
  onClose,
}: {
  lines: Spoken[];
  empty: string;
  onClose?: () => void;
}) {
  const log = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows every new line.
  useLayoutEffect(() => {
    const node = log.current;
    if (node && following.current) node.scrollTop = node.scrollHeight;
  }, [lines]);
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate text-heading3 font-semibold tracking-[-0.01em]">Transcript</h2>
        {onClose ? (
          <Button variant="ghost" size="icon" aria-label="Close transcript" onClick={onClose}>
            <X />
          </Button>
        ) : null}
      </div>
      <div
        ref={log}
        role="log"
        aria-label="Transcript"
        aria-live="off"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain select-text"
        onScroll={({ currentTarget: box }) => {
          following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 36;
        }}
      >
        {lines.length === 0 ? (
          <p className="text-body-sm text-ink-secondary">{empty}</p>
        ) : (
          lines.map((line) => <TranscriptLine key={line.key} line={line} />)
        )}
      </div>
    </section>
  );
}

export function TranscriptLine({ line }: { line: Spoken }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        {line.look ? <BotAvatar look={line.look} size={20} /> : null}
        <bdi className="truncate text-body-sm font-semibold">{line.name}</bdi>
        <span className="shrink-0 text-label text-ink-secondary tabular-nums">
          {new Date(line.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      <p className="text-body-lg wrap-anywhere whitespace-pre-wrap" dir="auto">
        {line.text}
      </p>
    </div>
  );
}

export function LiveBar({
  title,
  status,
  startedAt,
  hint,
  children,
}: {
  title: string;
  status: string;
  startedAt: number;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="elevated flex w-full animate-rise flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-2.5 text-body-sm"
    >
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-success/15 text-success"
      >
        <AudioLines className="size-[18px] animate-pulse motion-reduce:animate-none" />
      </span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate font-semibold">{title}</span>
        <span className="flex items-center gap-1.5 text-label text-ink-secondary">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
          <span className="truncate">{status}</span>
          {startedAt ? <Elapsed from={startedAt} /> : null}
        </span>
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-1.5">{children}</span>
      {hint ? (
        <span
          role="status"
          className="flex w-full min-w-0 items-start gap-2 rounded-xl bg-warning/10 px-3 py-1.5 text-label text-warning"
        >
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {hint}
        </span>
      ) : null}
    </section>
  );
}

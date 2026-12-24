import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { BotAvatar, type Look } from "../bots/avatar.tsx";

/** A small picture for a place that is still empty: a Peeker in front of what will be there. */
export function Scene({ look, icon: Icon }: { look: Look; icon: LucideIcon }) {
  return (
    <div aria-hidden="true" className="relative mx-auto h-[104px] w-[184px] select-none">
      <Sheet className="top-3 left-1 -rotate-[9deg]" lines={[80, 100, 55]} />
      <Sheet className="top-3 right-1 rotate-[8deg]" lines={[100, 60, 85]} />
      <div className="absolute inset-x-0 bottom-0 flex justify-center">
        <BotAvatar look={look} size={84} />
      </div>
      <span
        className="animate-pop absolute top-0 right-7 grid size-9 place-items-center rounded-xl text-white shadow-lg"
        style={{ backgroundColor: look.color }}
      >
        <Icon className="size-[18px]" strokeWidth={2} />
      </span>
    </div>
  );
}

function Sheet({ className, lines }: { className: string; lines: number[] }) {
  return (
    <span
      className={`absolute flex h-[76px] w-[84px] flex-col gap-2 rounded-xl border-[0.5px] border-ink/10 bg-raised p-3 shadow-lg ${className}`}
    >
      {lines.map((width) => (
        <span
          key={width}
          className="h-1.5 rounded-full bg-ink/[0.09]"
          style={{ width: `${width}%` }}
        />
      ))}
    </span>
  );
}

export function EmptyState({
  look,
  icon,
  title,
  children,
  action,
  className = "",
}: {
  look: Look;
  icon: LucideIcon;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center px-6 py-8 text-center ${className}`}>
      <Scene look={look} icon={icon} />
      <h3 className="mt-5 text-body-lg font-medium text-ink">{title}</h3>
      {children ? (
        <p className="mt-1 max-w-[42ch] text-body-sm text-pretty text-ink-secondary">{children}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

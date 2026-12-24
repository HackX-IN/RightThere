import { Maximize2, Minus, X } from "lucide-react";
import { desktop } from "../lib/desktop.ts";
import { cn } from "../lib/utils.ts";

/** macOS draws its own window buttons. Windows gets the same three, in the same corner. */
export const drawsWindowButtons = desktop !== undefined && desktop.platform !== "darwin";

const BUTTONS = [
  { label: "Close", action: "close", colour: "bg-[#ff5f57]", icon: X },
  { label: "Minimize", action: "minimize", colour: "bg-[#febc2e]", icon: Minus },
  { label: "Maximize", action: "maximize", colour: "bg-[#28c840]", icon: Maximize2 },
] as const;

export function WindowButtons({ className }: { className?: string }) {
  if (!drawsWindowButtons) return null;
  return (
    <div className={cn("group/lights flex shrink-0 items-center gap-2", className)}>
      {BUTTONS.map(({ label, action, colour, icon: Icon }) => (
        <button
          key={action}
          type="button"
          aria-label={label}
          onClick={() => void desktop?.window(action)}
          className={cn(
            "relative grid size-3 place-items-center rounded-full text-black/60 inset-ring-[0.5px] inset-ring-black/15 outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-focus",
            colour,
          )}
        >
          <Icon
            aria-hidden="true"
            strokeWidth={3.5}
            className="size-2 opacity-0 group-hover/lights:opacity-100 group-focus-within/lights:opacity-100"
          />
        </button>
      ))}
    </div>
  );
}

/** For screens without a chat list: a strip that moves the window, with the buttons in it. */
export function WindowStrip() {
  if (!desktop) return null;
  return (
    <div className="drag fixed inset-x-0 top-0 z-[60] flex h-10 items-center ps-4">
      <WindowButtons />
    </div>
  );
}

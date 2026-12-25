// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useWidth } from "./use-width.ts";

const CLOSE_MS = 200;

/** Beside the chat when there is room, over it when there is not. */
export function SidePanel({
  open,
  wide = false,
  quiet = false,
  onClose,
  children,
}: {
  open: boolean;
  /** For live work, which needs more room. It has a width of its own. */
  wide?: boolean;
  /** It opened by itself, so the owner may be typing elsewhere. */
  quiet?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const normal = useWidth("panel-width", 340, 320, 560, -1);
  const large = useWidth("work-width", 480, 360, 860, -1);
  const { width, handle } = wide ? large : normal;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open && !quiet) ref.current?.focus({ preventScroll: true });
  }, [open, quiet]);
  // The content stays until the panel has slid shut.
  const [filled, setFilled] = useState(open);
  if (open && !filled) setFilled(true);
  const last = useRef(children);
  if (open) last.current = children;
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setFilled(false), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label="Details"
      inert={!open}
      onKeyDown={(event) => {
        const { target } = event;
        // Dialogs opened from the panel report their keys here as well.
        if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
        if (event.key !== "Escape" || event.defaultPrevented) return;
        // Text boxes save when they are left.
        target.blur();
        onClose();
      }}
      className={`absolute inset-y-0 end-0 z-20 flex min-h-0 max-w-full shrink-0 flex-col overflow-hidden bg-panel transition-[width] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] focus:outline-none has-[[role=separator]:active]:transition-none motion-reduce:transition-none lg:relative ${open ? "border-s-[0.5px] border-edge max-lg:shadow-2xl" : ""}`}
      style={{ width: open ? width : 0 }}
    >
      {filled ? (
        <>
          <hr
            {...handle}
            aria-label="Resize panel"
            className="absolute inset-y-0 start-0 z-30 m-0 hidden h-full w-2 cursor-col-resize touch-none border-0 bg-transparent hover:bg-edge focus-visible:bg-edge focus-visible:outline-none lg:block"
          />
          <div
            // Its own width, so that lines do not break anew while the panel moves.
            style={{ width }}
            className="h-full max-w-[100vw] animate-panel-in scroll-pt-15.5 overflow-y-auto px-4 pb-7"
          >
            {open ? children : last.current}
          </div>
        </>
      ) : null}
    </aside>
  );
}

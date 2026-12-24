// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { type ReactNode, useEffect, useRef } from "react";
import { useWidth } from "./use-width.ts";

/** Beside the chat when there is room, over it when there is not. */
export function SidePanel({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { width, handle } = useWidth("panel-width", 384, 320, 640, -1);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) ref.current?.focus({ preventScroll: true });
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
      className={`title-gap absolute inset-y-0 end-0 z-20 flex min-h-0 max-w-full shrink-0 flex-col overflow-hidden bg-background transition-[width] duration-150 ease-out focus:outline-none motion-reduce:transition-none lg:relative ${open ? "border-s border-sidebar-border max-lg:shadow-2xl" : ""}`}
      style={{ width: open ? width : 0 }}
    >
      {open ? (
        <>
          <hr
            {...handle}
            aria-label="Resize panel"
            className="absolute inset-y-0 start-0 z-30 m-0 hidden h-full w-2 cursor-col-resize touch-none border-0 bg-transparent hover:bg-border focus-visible:bg-border focus-visible:outline-none lg:block"
          />
          <div className="thin-scroll h-full w-full scroll-pt-15.5 overflow-y-auto px-5 pb-[17px]">
            {children}
          </div>
        </>
      ) : null}
    </aside>
  );
}

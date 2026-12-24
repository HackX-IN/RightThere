// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../ui/button.tsx";

/** The top row of a right-hand panel. It stays at the top while the panel scrolls. */
export function PanelHeader({
  title,
  actions,
  closeLabel = "Close panel",
  onClose,
}: {
  /** Without a title, the panel scrolls visibly under the buttons. */
  title?: ReactNode;
  actions?: ReactNode;
  closeLabel?: string;
  onClose: () => void;
}) {
  return (
    <div
      className={`sticky top-0 z-10 -mx-5 flex items-center px-5 pt-3 pb-3.5 md:pt-2 md:pb-4.5 ${title ? "justify-between bg-background" : "pointer-events-none justify-end gap-2 *:pointer-events-auto"}`}
    >
      {title ? <span className="min-w-0 text-body text-muted-foreground">{title}</span> : null}
      <div className="flex gap-2">
        {actions}
        <Button variant="floating" size="icon-lg" aria-label={closeLabel} onClick={onClose}>
          <X className="size-4.5" strokeWidth={1.75} />
        </Button>
      </div>
    </div>
  );
}

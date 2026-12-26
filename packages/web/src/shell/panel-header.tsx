// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { desktop } from "../lib/desktop.ts";
import { Button } from "../ui/button.tsx";

/** The top row of a right-hand panel. It stays at the top while the panel scrolls. */
export function PanelHeader({
  title,
  actions,
  closeLabel = "Close panel",
  onClose,
}: {
  /** Without a title, the panel fades out under the buttons. */
  title?: ReactNode;
  actions?: ReactNode;
  closeLabel?: string;
  onClose: () => void;
}) {
  return (
    <div
      className={`drag sticky top-0 z-10 -mx-4 flex h-[60px] items-center px-4 ${title ? "justify-between bg-panel" : "pointer-events-none justify-end gap-2 bg-linear-to-b from-panel from-55% to-transparent *:pointer-events-auto"}`}
    >
      {title ? (
        // In the narrowest window the panel starts under the Mac's own window buttons.
        <h2
          data-mac={desktop?.platform === "darwin" || undefined}
          className="min-w-0 text-body-lg font-medium max-[560px]:data-mac:ps-18"
        >
          {title}
        </h2>
      ) : null}
      <div className="flex gap-2">
        {actions}
        <Button variant="round" size="icon-lg" aria-label={closeLabel} onClick={onClose}>
          <X />
        </Button>
      </div>
    </div>
  );
}

// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import type * as React from "react";
import { cn } from "../lib/utils.ts";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // off-scale: 16px below md stops iOS Safari zooming into a focused field.
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-ink/[0.04] px-3 py-2 text-[16px]/6 text-foreground transition-[border-color,box-shadow] outline-none placeholder:text-placeholder focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/20 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/20 md:text-body",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };

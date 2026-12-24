// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import type * as React from "react";
import { cn } from "../lib/utils.ts";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // off-scale: 16px below md stops iOS Safari zooming into a focused field.
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-(--button-line) bg-ink/[0.04] px-3 py-2 text-[16px]/6 text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-focus disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-body",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };

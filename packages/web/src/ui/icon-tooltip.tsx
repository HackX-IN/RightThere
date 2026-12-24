// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import type { ComponentProps, ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.tsx";

/** Shows `label` beside an icon-only control. The control keeps its own accessible name. */
export function IconTooltip({
  label,
  side = "top",
  children,
}: {
  label: string;
  side?: NonNullable<ComponentProps<typeof TooltipContent>["side"]>;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

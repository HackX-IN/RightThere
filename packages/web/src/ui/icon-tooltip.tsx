// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { type ComponentProps, cloneElement, type ReactElement } from "react";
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
      {/* One tooltip is enough, so an icon button inside keeps its own to itself. */}
      <TooltipTrigger
        render={
          // A plain element has no tooltip of its own to switch off.
          typeof children.type === "string"
            ? children
            : cloneElement(children as ReactElement<{ tip?: boolean }>, { tip: false })
        }
      />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

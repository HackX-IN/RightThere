// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import { controlHeight, controlSquare } from "../lib/control-size.ts";
import { stateClassName } from "../lib/utils.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip.tsx";

const buttonVariants = cva(
  "press group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-border text-body-sm font-medium whitespace-nowrap transition-[background-color,color,scale] duration-[120ms] outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-ink text-app hover:bg-primary-hover disabled:bg-primary-disabled disabled:text-ink-tertiary",
        // Wears the colour of one bot, given by `--bot-button` around it.
        bot: "bot-button",
        outline:
          "border-(--button-line) bg-(--button-wash) text-ink hover:bg-(--button-wash-hover) aria-expanded:bg-(--button-wash-hover) disabled:opacity-45",
        secondary:
          "bg-ink/[0.06] text-ink hover:bg-ink/[0.1] aria-expanded:bg-ink/[0.1] disabled:opacity-45",
        ghost:
          "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink active:bg-ink/[0.08] aria-expanded:bg-menu-active aria-expanded:text-ink disabled:opacity-45",
        destructive: "bg-danger-fill text-white hover:brightness-110 disabled:opacity-45",
        // Neutral until hovered or pressed, so a page of rows isn't lined with red.
        "destructive-secondary":
          "bg-ink/[0.06] text-ink hover:bg-danger/10 hover:text-danger disabled:opacity-45",
        "destructive-ghost":
          "text-ink-secondary hover:bg-danger/10 hover:text-danger disabled:opacity-45",
        link: "text-link underline-offset-2 hover:underline",
        text: "text-ink-secondary hover:text-ink aria-expanded:text-ink",
        // Floats over scrolling content, so it carries the raised surface.
        floating: "elevated elevated-hover text-ink/85 hover:text-ink",
        // The small round controls in the composer and at the top of a panel.
        round:
          "bg-ink/[0.06] text-ink-secondary inset-ring-[0.5px] inset-ring-ink/[0.08] hover:bg-ink/[0.09] hover:text-ink aria-expanded:bg-ink/[0.09] aria-expanded:text-ink disabled:opacity-45",
      },
      size: {
        default: `${controlHeight.default} gap-2 px-3.5`,
        xs: `${controlHeight.xs} gap-1 px-2 text-label [&_svg:not([class*='size-'])]:size-3`,
        sm: `${controlHeight.sm} gap-1.5 px-3 [&_svg:not([class*='size-'])]:size-3.5`,
        lg: `${controlHeight.lg} gap-2 px-4 text-body`,
        xl: `${controlHeight.xl} gap-2 px-6 text-body-lg`,
        icon: controlSquare.default,
        "icon-xs": `${controlSquare.xs} [&_svg:not([class*='size-'])]:size-3`,
        "icon-sm": controlSquare.sm,
        "icon-lg": controlSquare.lg,
      },
    },
    // A text button reads as text, so it sits flush with what is around it.
    compoundVariants: [{ variant: "text", className: "px-0" }],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  tip = true,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /** Off where something else already says what an icon button does. */
    tip?: boolean;
  }) {
  const button = (
    <ButtonPrimitive
      data-slot="button"
      className={stateClassName(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
  // A button with only a picture says its name on hover and on keyboard focus.
  const name = props["aria-label"];
  if (!tip || !name || !size?.startsWith("icon")) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}

export { Button, buttonVariants };

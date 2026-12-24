// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils.ts";

const sectionHeadingVariants = cva("font-medium", {
  variants: {
    variant: {
      heading: "text-body-sm text-ink",
      title: "text-body-lg text-ink",
      label: "text-body-sm text-ink-secondary",
    },
  },
  defaultVariants: { variant: "title" },
});

/**
 * Names a section within a page or panel; `heading` is the larger tier for settings sections and
 * `label` the quieter tier for side-panel groups.
 */
function SectionHeading({
  as: Tag = "h3",
  variant,
  className,
  ...props
}: ComponentProps<"h3"> &
  VariantProps<typeof sectionHeadingVariants> & { as?: "h2" | "h3" | "h4" }) {
  return (
    <Tag
      data-slot="section-heading"
      className={cn(sectionHeadingVariants({ variant }), className)}
      {...props}
    />
  );
}

export { SectionHeading };

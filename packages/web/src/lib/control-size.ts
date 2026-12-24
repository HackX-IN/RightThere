// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
export type ControlSize = "xs" | "sm" | "default" | "lg" | "xl";

/**
 * The Tailwind classes for each control height, used by every form control
 * (Button, SelectTrigger, OptionSelect, Input). Tailwind finds classes by reading source, so they
 * are written out;
 */
export const controlHeight = {
  xs: "h-6",
  sm: "h-7",
  default: "h-8",
  lg: "h-9",
  xl: "h-12",
} as const satisfies Record<ControlSize, string>;

/** Square controls, such as icon buttons, on the same scale. */
export const controlSquare = {
  xs: "size-6",
  sm: "size-7",
  default: "size-8",
  lg: "size-9",
} as const satisfies Partial<Record<ControlSize, string>>;

export type FieldSize = Exclude<ControlSize, "xs">;

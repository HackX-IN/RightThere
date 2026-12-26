// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useId } from "react";
import { cn } from "../lib/utils.ts";
import { Label } from "../ui/label.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Switch } from "../ui/switch.tsx";

export const SETTINGS_CONTENT_WIDTH = "max-w-[640px]";

/**
 * A titled list of settings rows sharing one bordered surface. Pass `as="ul"` or `as="ol"` when
 * the children are `li` items.
 */
export function SettingsGroup({
  title,
  action,
  as: List = "div",
  className,
  children,
  "data-testid": testId,
}: {
  title?: ReactNode;
  /** One control for the whole group, at the end of its title row (shown even without a title). */
  action?: ReactNode;
  as?: "div" | "ul" | "ol";
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <section data-testid={testId} className={className}>
      {title || action ? (
        <div className="mb-2.5 flex min-h-7 items-center justify-end gap-3 px-4">
          {title ? (
            <SectionHeading data-setting-label variant="heading" className="me-auto">
              {title}
            </SectionHeading>
          ) : null}
          {action}
        </div>
      ) : null}
      <List className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
        {children}
      </List>
    </section>
  );
}

/** A bordered block of content that is not a list of rows, such as a plan or a usage summary. */
export function SettingsCard({
  className,
  children,
  "data-testid": testId,
}: {
  className?: string;
  children: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <div data-testid={testId} className={cn("settings-card rounded-xl bg-menu p-4", className)}>
      {children}
    </div>
  );
}

export function IconTile({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink/[0.06] text-ink-secondary [&_svg]:size-[18px] [&_svg]:stroke-[1.75]"
    >
      {children}
    </span>
  );
}

/**
 * One setting: its label and description in one column, the control beside them. The text wraps
 * inside its column, so the control only moves below it on a narrow screen. Detail goes below.
 * With `labelFor`, the label names the control with that id, and the label and description have
 * the ids `${labelFor}-label` and `${labelFor}-description` for its `aria-labelledby` and
 * `aria-describedby`.
 */
export function SettingsRow({
  label,
  labelFor,
  description,
  control,
  icon,
  leading,
  children,
}: {
  label: ReactNode;
  icon?: ReactNode;
  /** Stands where the icon does, without the tile. */
  leading?: ReactNode;
  labelFor?: string;
  description?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-slot="settings-row" className="px-4 py-2.5">
      <div className="flex min-h-7 items-center gap-x-3">
        {leading ?? (icon ? <IconTile>{icon}</IconTile> : null)}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
          <div className={cn("min-w-0 flex-1", description ? "basis-32" : "basis-20")}>
            {labelFor ? (
              <Label
                data-setting-label
                id={`${labelFor}-label`}
                htmlFor={labelFor}
                className="text-body leading-5 font-normal text-ink"
              >
                {label}
              </Label>
            ) : (
              <div data-setting-label className="text-body text-foreground">
                {label}
              </div>
            )}
            {description ? (
              <div
                id={labelFor ? `${labelFor}-description` : undefined}
                className="mt-0.5 text-body-sm text-ink-secondary"
              >
                {description}
              </div>
            ) : null}
          </div>
          {control ? (
            <div className="flex max-w-full shrink-0 items-center gap-2">{control}</div>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/** A setting that is on or off and applies at once. */
export function SettingsSwitchRow({
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
  icon,
  children,
  "data-testid": testId,
}: {
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  children?: ReactNode;
  "data-testid"?: string;
}) {
  const id = useId();
  return (
    <SettingsRow
      icon={icon}
      label={label}
      labelFor={id}
      description={description}
      control={
        <Switch
          id={id}
          // Named from the label explicitly: Base UI only finds it after hydration otherwise.
          aria-labelledby={`${id}-label`}
          aria-describedby={description ? `${id}-description` : undefined}
          data-testid={testId}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      }
    >
      {children}
    </SettingsRow>
  );
}

/** A row that opens a page of its own, inside a `SettingsGroup` list. */
export function SettingsListRow({
  leading,
  label,
  labelTestId,
  disabled,
  onClick,
  className,
  children,
}: {
  leading?: ReactNode;
  label: ReactNode;
  labelTestId?: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-start whitespace-nowrap outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-ink/[0.03] active:bg-ink/[0.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus",
        className,
      )}
    >
      {leading}
      <span data-testid={labelTestId} className="min-w-0 flex-auto truncate text-body text-ink">
        {label}
      </span>
      {children}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
    </button>
  );
}

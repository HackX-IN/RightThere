// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { Input as InputPrimitive } from "@base-ui/react/input";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import * as React from "react";
import type { FieldSize } from "../lib/control-size.ts";
import { controlHeight } from "../lib/control-size.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "./button.tsx";

type InputProps = Omit<React.ComponentProps<"input">, "size"> & {
  size?: FieldSize;
  /** In place of the button that shows a hidden value. `null` leaves it away. */
  trailing?: React.ReactNode;
};

const inputClass =
  // off-scale: 16px below md stops iOS Safari zooming into a focused field.
  "w-full min-w-0 rounded-lg border border-input bg-ink/[0.04] px-3 py-1 text-[16px]/6 text-foreground transition-[border-color,box-shadow] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-body file:font-medium file:text-foreground placeholder:text-placeholder focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/20 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/20 md:text-body";

const inputSize: Record<FieldSize, string> = {
  sm: controlHeight.sm,
  default: controlHeight.default,
  lg: controlHeight.lg,
  xl: `${controlHeight.xl} rounded-xl px-4 md:text-body-lg`,
};

/** The labels of the show/hide button on hidden fields; the kit itself is not translated. */
const RevealLabelsContext = React.createContext({ show: "Show it", hide: "Hide it" });

/** Supplies translated labels for the show/hide button of every hidden field below it. */
function InputRevealLabelsProvider({
  show,
  hide,
  children,
}: {
  show: string;
  hide: string;
  children: React.ReactNode;
}) {
  const labels = React.useMemo(() => ({ show, hide }), [show, hide]);
  return <RevealLabelsContext.Provider value={labels}>{children}</RevealLabelsContext.Provider>;
}

function Input({ className, type, size = "lg", trailing, ...props }: InputProps) {
  if (type === "password") {
    return <HiddenInput className={className} size={size} trailing={trailing} {...props} />;
  }
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      data-size={size}
      className={cn(inputClass, inputSize[size], className)}
      {...props}
    />
  );
}

/**
 * A field whose value is hidden, with a button that shows it. The caller's classes go on the
 * input like any other field. The input is a block, so its margins pass through the wrapper and
 * the button stays centred on the field.
 */
function HiddenInput({
  className,
  size = "lg",
  disabled,
  trailing,
  ...props
}: Omit<InputProps, "type">) {
  const labels = React.useContext(RevealLabelsContext);
  const [shown, setShown] = React.useState(false);
  // Disabling the field, say while a form submits, hides the value again, and it stays hidden
  // when the field is enabled again.
  if (disabled && shown) setShown(false);
  const visible = shown && !disabled;
  return (
    <div data-slot="input-reveal" className="relative w-full min-w-0">
      <InputPrimitive
        type={visible ? "text" : "password"}
        data-slot="input"
        data-size={size}
        disabled={disabled}
        className={cn(
          inputClass,
          inputSize[size],
          "block",
          className,
          size === "xl" ? "pr-12" : trailing ? "pr-24" : "pr-10",
        )}
        {...props}
      />
      {trailing === undefined ? (
        <Button
          type="button"
          variant="ghost"
          size={size === "xl" ? "icon" : "icon-sm"}
          disabled={disabled}
          aria-label={visible ? labels.hide : labels.show}
          // A click leaves the caret in the field; the keyboard still reaches the button.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShown((current) => !current)}
          className={cn(
            "absolute inset-y-0 my-auto text-muted-foreground",
            size === "xl" ? "right-2" : "right-1",
          )}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
      ) : trailing ? (
        <span className="absolute inset-y-0 right-1 flex items-center">{trailing}</span>
      ) : null}
    </div>
  );
}

export { Input, InputRevealLabelsProvider };

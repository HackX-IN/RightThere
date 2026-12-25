import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import { cn } from "../lib/utils.ts";
import { Button } from "./button.tsx";

const lost = () =>
  document.activeElement === null ||
  document.activeElement === document.body ||
  document.activeElement.matches("[role=dialog], [inert] *");

/** A question in the page: it takes the focus, Escape cancels only it, and the focus goes back. */
export function useQuestion(asking: boolean, onCancel: () => void, busy = false) {
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const leave = useRef(() => {});
  leave.current = () => busy || onCancel();

  const back = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    if (!asking) {
      // Before a dialog around it notices that the focused button is gone, and takes the focus.
      back.current?.();
      back.current = null;
      return;
    }
    const before = document.activeElement;
    const around: Element[] = [];
    for (let at: Element | null = root.current; at; at = at.parentElement) around.push(at);
    const restore = () => lost() && focusNear(before, around);
    back.current = restore;
    cancel.current?.focus();
    // Dialogs close on Escape from anywhere, so the question has to hear it before they do.
    const press = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      leave.current();
    };
    addEventListener("keydown", press, true);
    return () => {
      removeEventListener("keydown", press, true);
      // When the row or the page went away with it, the dialog takes the focus first.
      setTimeout(restore, 60);
    };
  }, [asking]);
  // The buttons are off while it works, which drops the focus.
  useEffect(() => {
    if (asking && !busy && lost()) cancel.current?.focus();
  }, [asking, busy]);
  return { root, cancel };
}

/**
 * Asks before something is deleted, in the place of the control that asked, so that no window opens
 * on top of another. The children stay underneath and keep their room, so the rest does not move.
 * Where nothing else is open, `ConfirmDialog` asks instead.
 */
export function ConfirmInline({
  asking,
  question,
  description,
  confirmLabel,
  busy = false,
  failed = false,
  tight = false,
  className,
  onCancel,
  onConfirm,
  children,
}: {
  asking: boolean;
  question: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  failed?: boolean;
  /** For a bar of a fixed height: nothing wraps. */
  tight?: boolean;
  /** Room around the question, the same as the children have. */
  className?: string;
  onCancel: () => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const { root, cancel } = useQuestion(asking, onCancel, busy);

  return (
    <div ref={root} className="grid min-h-11 min-w-0 grid-cols-1 items-center">
      <div inert={asking} className={cn("col-start-1 row-start-1 min-w-0", asking && "invisible")}>
        {children}
      </div>
      {asking ? (
        <fieldset
          aria-labelledby={`${id}-question`}
          className={cn(
            "col-start-1 row-start-1 flex min-w-0 animate-page items-center gap-x-3 gap-y-2",
            !tight && "flex-wrap",
            className,
          )}
        >
          <div className="min-w-0 flex-1 basis-52">
            <p
              id={`${id}-question`}
              className={cn("text-body text-ink", tight ? "truncate" : "wrap-anywhere")}
            >
              {question}
            </p>
            <p
              id={`${id}-description`}
              className={cn("text-body-sm text-ink-secondary", tight && "truncate")}
            >
              {description}
            </p>
            {failed && !busy ? (
              <p role="alert" className="text-body-sm text-danger">
                That did not work. Nothing was changed.
              </p>
            ) : null}
          </div>
          <div className="ms-auto flex shrink-0 items-center gap-2">
            <Button
              ref={cancel}
              type="button"
              variant="secondary"
              size="sm"
              aria-describedby={`${id}-description`}
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}

/** Back to where the focus was, or to the nearest control that is left when that is gone. */
function focusNear(before: Element | null, around: Element[]) {
  if (before instanceof HTMLElement && before !== document.body && before.isConnected) {
    before.focus();
    if (document.activeElement === before) return;
  }
  for (const element of around) {
    if (!element.isConnected || element === document.body) continue;
    const next = [
      ...element.querySelectorAll<HTMLElement>("button:enabled, a[href], input:enabled"),
    ].find((one) => one.checkVisibility() && !one.closest("[inert]") && one.tabIndex >= 0);
    if (next) {
      next.focus();
      return;
    }
  }
}

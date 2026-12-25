import { ArrowUpRight, Check, CircleAlert, ClipboardPaste, Copy, LockKeyhole } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../lib/utils.ts";
import { Button } from "./button.tsx";
import { ConfirmInline } from "./confirm-inline.tsx";
import { Input } from "./input.tsx";
import { Label } from "./label.tsx";
import { OptionSelect } from "./option-select.tsx";
import { Spinner } from "./spinner.tsx";

/** True inside a dialog that is itself the card, so that a form does not draw a second one. */
export const PlainForms = createContext(false);
const FormState = createContext({ tried: false, busy: false });

/** What a form has to know about its `useSave`. */
interface Saving {
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  reset: () => void;
}

const FIRST =
  "[data-slot=form-field] :is(input:not([type=radio], [type=file]), textarea, [role=combobox]):enabled";

/**
 * Every form of the app: its parts in one card, and the buttons below them at a steady place.
 *
 * The main button always works. Pressed too early, it says at each field what is missing and moves
 * the focus to the first one. Enter saves, in a text of many lines together with Ctrl or ⌘.
 */
export function Form({
  title,
  save,
  submit,
  onSubmit,
  onCancel,
  problem,
  saved,
  idle = false,
  quiet = false,
  start = true,
  extra,
  confirm,
  bare = false,
  className,
  children,
}: {
  /** Above the card, for a form that shares its page. */
  title?: ReactNode;
  save: Saving;
  submit?: ReactNode;
  onSubmit: () => void;
  onCancel?: () => void;
  /** What went wrong, when it does not belong to one field. */
  problem?: string | null | false | undefined;
  /** Said next to the buttons after saving, for a form that stays open. */
  saved?: string;
  /** Nothing to save: the buttons are away. */
  idle?: boolean;
  /** Next to a form that matters more: its button is not the main one of the page. */
  quiet?: boolean;
  /** Takes the focus when it appears. */
  start?: boolean;
  /** Another action, such as deleting, at the other end of the buttons. */
  extra?: ReactNode;
  /** A question that takes the place of the buttons. */
  confirm?: Omit<ComponentProps<typeof ConfirmInline>, "children" | "className">;
  /** Without a card and buttons of its own, for one field inside another surface. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const plain = use(PlainForms) || bare;
  const form = useRef<HTMLFormElement>(null);
  const [tried, setTried] = useState(false);
  const busy = save.isPending;
  useLayoutEffect(() => {
    if (start) form.current?.querySelector<HTMLElement>(FIRST)?.focus({ preventScroll: true });
  }, [start]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    const oneLine = event.target.rows === 1 && !event.shiftKey;
    if (!event.ctrlKey && !event.metaKey && !oneLine) return;
    event.preventDefault();
    form.current?.requestSubmit();
  };
  const done = saved && save.isSuccess ? saved : null;
  const bar = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {extra}
      <span role="status" className="me-auto">
        {done ? <SavedMark>{done}</SavedMark> : null}
      </span>
      {idle ? null : (
        <div className="flex shrink-0 gap-2">
          {onCancel ? (
            <Button type="button" variant="ghost" size="lg" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <FormSubmit variant={quiet ? "secondary" : "default"}>{submit}</FormSubmit>
        </div>
      )}
    </div>
  );
  return (
    <form
      ref={form}
      noValidate
      aria-busy={busy}
      className={className}
      onKeyDown={onKeyDown}
      onChange={() => {
        if (save.isError || save.isSuccess) save.reset();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const wrong = form.current?.querySelector("[data-problem]");
        setTried(Boolean(wrong));
        if (!wrong) return onSubmit();
        wrong.querySelector<HTMLElement>(":is(input, textarea, button):enabled")?.focus();
      }}
    >
      <FormState value={{ tried, busy }}>
        {title ? <h3 className="mb-2.5 px-4 text-body-sm font-medium">{title}</h3> : null}
        <div
          className={cn(
            !bare && "divide-y-[0.5px] divide-edge",
            !plain && "settings-card rounded-xl bg-menu",
          )}
        >
          {children}
          {bare || (idle && !done && !problem) ? null : (
            <div className={cn("space-y-3 py-3", plain ? "pt-4 pb-0" : "px-4")}>
              {problem ? <Problem>{problem}</Problem> : null}
              {confirm ? <ConfirmInline {...confirm}>{bar}</ConfirmInline> : bar}
            </div>
          )}
        </div>
      </FormState>
    </form>
  );
}

/** Fields that belong together. Between two parts there is a line. */
export function FormPart({ className, children }: { className?: string; children: ReactNode }) {
  const plain = use(PlainForms);
  return (
    <div className={cn("space-y-5", plain ? "py-4 first:pt-0" : "p-4", className)}>{children}</div>
  );
}

/** The button that saves. It keeps its width and the focus while it works. */
export function FormSubmit({ children, ...props }: ComponentProps<typeof Button>) {
  const { busy } = use(FormState);
  return (
    <Button
      type="submit"
      size="lg"
      className="grid min-w-20 aria-disabled:cursor-progress"
      disabled={busy}
      focusableWhenDisabled
      {...props}
    >
      <span className={cn("col-start-1 row-start-1", busy && "opacity-0")}>{children}</span>
      {busy ? <Spinner className="col-start-1 row-start-1 justify-self-center" /> : null}
    </Button>
  );
}

function Problem({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="flex gap-1.5 text-body-sm text-danger">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

export function SavedMark({ children = "Saved" }: { children?: ReactNode }) {
  return (
    <span className="flex animate-page items-center gap-1.5 text-body-sm text-success">
      <Check aria-hidden="true" className="size-3.5" />
      {children}
    </span>
  );
}

interface Control {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
}

/**
 * A label, its control and one line below it: the help, or what is wrong instead.
 * With a function as its child it names one control. Otherwise it is a group of them.
 */
export function FormField({
  label,
  help,
  optional = false,
  aside,
  missing,
  problem,
  failed,
  className,
  children,
}: {
  label: ReactNode;
  help?: ReactNode;
  optional?: boolean;
  /** At the end of the label's line, such as where to get a key. */
  aside?: ReactNode;
  /** What to do while it is empty. Said once the owner tried to save. */
  missing?: string | false;
  /** What is wrong with it. Said once the owner left the field. */
  problem?: string | false;
  /** What the server said about it. */
  failed?: string | null | false;
  className?: string;
  children: ReactNode | ((control: Control) => ReactNode);
}) {
  const id = useId();
  const { tried } = use(FormState);
  const [left, setLeft] = useState(false);
  const wrong = missing ? tried && missing : (tried || left) && problem;
  const note = wrong || failed || help;
  const noteId = note ? `${id}-note` : undefined;
  const single = typeof children === "function";
  const names = { id: `${id}-label`, className: "min-w-0" };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notices that the focus left.
    <div
      data-slot="form-field"
      data-problem={missing || problem ? "" : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setLeft(true);
      }}
      className={cn("min-w-0", className)}
      {...(!single && {
        role: "group",
        "aria-labelledby": names.id,
        "aria-describedby": noteId,
      })}
    >
      <div className="mb-1.5 flex min-h-[18px] items-baseline justify-between gap-3">
        {single ? (
          <Label {...names} htmlFor={id}>
            {label}
          </Label>
        ) : (
          <span {...names} className="min-w-0 text-body-sm font-medium text-ink">
            {label}
          </span>
        )}
        {optional ? <span className="shrink-0 text-label text-ink-tertiary">Optional</span> : aside}
      </div>
      {single
        ? children({
            id,
            "aria-describedby": noteId,
            "aria-invalid": wrong || failed ? true : undefined,
          })
        : children}
      {note ? (
        <div className="mt-1.5">
          {failed && !wrong ? (
            <Problem id={noteId ?? ""}>{failed}</Problem>
          ) : (
            <p
              id={noteId}
              className={cn(
                "text-body-sm text-pretty",
                wrong ? "text-danger" : "text-ink-secondary",
              )}
            >
              {note}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Opens in the browser. */
export function FormLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex shrink-0 items-center gap-0.5 rounded text-body-sm text-link underline-offset-2 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      {children}
      <ArrowUpRight aria-hidden="true" className="size-3.5" />
    </a>
  );
}

/** A choice from a list that looks like the text fields around it. */
export function FormSelect<T extends string>({
  className,
  ...props
}: ComponentProps<typeof OptionSelect<T>>) {
  return (
    <OptionSelect
      size="lg"
      className={cn(
        "w-full rounded-lg border border-input bg-ink/[0.04] text-[16px]/6 hover:bg-ink/[0.07] focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus/20 focus-visible:outline-none aria-invalid:border-danger md:text-body",
        className,
      )}
      {...props}
    />
  );
}

/** Two or three answers, side by side. With a line about each, they are cards. */
export function FormChoice<T extends string>({
  value,
  options,
  onValueChange,
}: {
  value: T;
  options: readonly { value: T; label: string; about?: string; icon?: ReactNode }[];
  onValueChange: (value: T) => void;
}) {
  const name = useId();
  const cards = options.some(({ about }) => about);
  return (
    <div
      className={
        cards
          ? "grid gap-2 sm:grid-cols-2"
          : "grid h-9 auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-ink/[0.06] p-0.5"
      }
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "relative flex transition-colors duration-[120ms] has-focus-visible:outline-2 has-focus-visible:outline-focus",
            cards
              ? "gap-3 rounded-lg border border-input p-3 hover:bg-ink/[0.03] has-checked:border-ink has-checked:bg-ink/[0.04]"
              : "items-center justify-center rounded-md text-body-sm font-medium text-ink-secondary hover:text-ink has-checked:bg-segment has-checked:text-ink has-checked:shadow-sm",
          )}
        >
          <input
            type="radio"
            name={name}
            aria-label={option.label}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            checked={option.value === value}
            onChange={() => onValueChange(option.value)}
          />
          {option.icon ? (
            <span aria-hidden="true" className="mt-px text-ink-secondary [&_svg]:size-[18px]">
              {option.icon}
            </span>
          ) : null}
          <span className="min-w-0">
            <span className={cards ? "block text-body text-ink" : undefined}>{option.label}</span>
            {option.about ? (
              <span className="mt-0.5 block text-body-sm text-pretty text-ink-secondary">
                {option.about}
              </span>
            ) : null}
          </span>
        </label>
      ))}
    </div>
  );
}

/** Below every key and token that is saved. */
export const SECRET_NOTE = (
  <span className="flex gap-1.5">
    <LockKeyhole aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
    Stored encrypted and never shown again.
  </span>
);

/** The desktop app and some browsers do not let a page read the clipboard. */
function useCanPaste(): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    let here = true;
    if (typeof navigator.clipboard?.readText !== "function") return;
    // TypeScript does not know this name, and browsers without it ask on their own.
    navigator.permissions
      .query({ name: "clipboard-read" as PermissionName })
      .then(({ state }) => state !== "denied")
      .catch(() => true)
      .then((allowed) => here && setCan(allowed));
    return () => {
      here = false;
    };
  }, []);
  return can;
}

/** A key, token or passphrase. Empty, it offers to paste. Filled, it can be shown. */
export function SecretInput({
  value,
  onValueChange,
  fresh = false,
  ...props
}: Omit<ComponentProps<typeof Input>, "type" | "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  /** For a passphrase that the owner makes up here. */
  fresh?: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  const canPaste = useCanPaste();
  const [refused, setRefused] = useState(false);
  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) onValueChange(text);
    } catch {
      setRefused(true);
    }
    field.current?.focus();
  };
  return (
    <Input
      ref={field}
      type="password"
      autoComplete={fresh ? "new-password" : "off"}
      spellCheck={false}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      trailing={
        value ? undefined : canPaste && !refused && !fresh ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Paste from the clipboard"
            onClick={() => void paste()}
          >
            <ClipboardPaste />
            Paste
          </Button>
        ) : null
      }
      {...props}
    />
  );
}

/** Something to enter elsewhere. */
export function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="flex min-h-9 items-center gap-2 rounded-lg bg-ink/[0.06] py-1 ps-3 pe-1">
      <code className="min-w-0 flex-1 font-mono text-body-sm select-all wrap-anywhere">{text}</code>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? <Check className="text-success" /> : <Copy />}
        <span role="status">{copied ? "Copied" : "Copy"}</span>
      </Button>
    </div>
  );
}

/** For addresses: what is wrong with this one, in plain words. */
export function addressProblem(text: string, example: string): string | false {
  const url = URL.parse(text.trim());
  const fine = url && (url.protocol === "https:" || url.protocol === "http:") && url.hostname;
  return !fine && `Enter the whole address, like ${example}`;
}

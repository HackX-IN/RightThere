import { ArrowUpRight } from "lucide-react";
import { createContext, type ReactNode, useContext, useId, useState } from "react";
import { desktop } from "../lib/desktop.ts";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog.tsx";
import { Button, buttonVariants } from "../ui/button.tsx";
import { useQuestion } from "../ui/confirm-inline.tsx";
import { useCopy } from "./use-copy.ts";

/** The only addresses that a text may lead to. */
export function isOutside(href: string): boolean {
  return URL.canParse(href) && ["https:", "http:", "mailto:"].includes(new URL(href).protocol);
}

const isMail = (link: string) => new URL(link).protocol === "mailto:";
const question = (link: string) => (isMail(link) ? "Write to this address?" : "Open this link?");
/** Where it leads, for a button or a card. */
export const placeOf = (link: string) =>
  isMail(link) ? new URL(link).pathname : new URL(link).host;

const Asking = createContext<(link: string, from: Element) => void>(() => {});

/**
 * Bots read pages and files that other people wrote, so a link in a reply may be a trap that
 * carries private text in its address. The owner sees the whole address before it opens.
 */
export function LinkQuestions({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<{ link: string; inDialog: boolean } | null>(null);
  const [ask] = useState(
    () => (link: string, from: Element) =>
      setAsked({ link, inDialog: from.closest("[role=dialog]") !== null }),
  );
  const close = () => setAsked(null);
  return (
    <Asking value={ask}>
      {children}
      {asked?.inDialog ? <InlineQuestion link={asked.link} onClose={close} /> : null}
      {asked && !asked.inDialog ? (
        <AlertDialog open onOpenChange={(open) => !open && close()}>
          <AlertDialogContent className="sm:max-w-md">
            <AlertDialogHeader className="place-items-start text-left">
              <AlertDialogTitle>{question(asked.link)}</AlertDialogTitle>
              <AlertDialogDescription className="max-h-60 overflow-y-auto break-all text-left text-foreground">
                {asked.link}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <Go link={asked.link} onClose={close} />
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </Asking>
  );
}

function Go({ link, small, onClose }: { link: string; small?: boolean; onClose: () => void }) {
  const [copied, copy] = useCopy();
  const size = small ? "sm" : "default";
  // The desktop app opens web pages only.
  if (desktop && isMail(link)) {
    return (
      <Button size={size} onClick={() => copy(placeOf(link))}>
        {copied ? "Copied" : "Copy address"}
      </Button>
    );
  }
  return (
    <a
      href={link}
      target="_blank"
      rel="noreferrer"
      className={buttonVariants({ size })}
      onClick={onClose}
    >
      <span className="max-w-60 truncate">
        {isMail(link) ? "Write email" : `Open ${placeOf(link)}`}
      </span>
    </a>
  );
}

/** The same question where a dialog is open already, at its lower edge instead of on top of it. */
function InlineQuestion({ link, onClose }: { link: string; onClose: () => void }) {
  const { root, cancel } = useQuestion(true, onClose);
  const id = useId();
  return (
    <div ref={root} className="sticky bottom-3 z-10 mt-3">
      <fieldset
        aria-labelledby={`${id}-question`}
        className="flex min-w-0 animate-page flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-edge bg-menu px-4 py-2.5 shadow-lg"
      >
        <div className="min-w-0 flex-1 basis-52">
          <p id={`${id}-question`} className="text-body text-ink">
            {question(link)}
          </p>
          <p
            id={`${id}-link`}
            className="max-h-28 overflow-y-auto text-body-sm break-all text-ink-secondary"
          >
            {link}
          </p>
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <Button
            ref={cancel}
            variant="secondary"
            size="sm"
            aria-describedby={`${id}-link`}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Go link={link} small onClose={onClose} />
        </div>
      </fieldset>
    </div>
  );
}

export const useLinkQuestion = () => useContext(Asking);

export function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  const ask = useLinkQuestion();
  return (
    <a
      href={href}
      rel="noreferrer"
      onClick={(event) => {
        event.preventDefault();
        ask(href, event.currentTarget);
      }}
      onAuxClick={(event) => event.preventDefault()}
    >
      {children}
      {isMail(href) ? null : <ArrowUpRight aria-hidden="true" className="outside-mark" />}
    </a>
  );
}

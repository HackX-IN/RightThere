import { ChevronLeft } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { PlainForms } from "../ui/form.tsx";

/** Where the settings window shows a page of a page, and what its back arrow does. */
export const SubpageHost = createContext<{
  host: HTMLElement | null;
  back: RefObject<(() => void) | null>;
} | null>(null);

/**
 * Something with details of its own. In the settings window it takes the place of the list, with a
 * way back, so no window opens on top of another. Anywhere else it is a dialog.
 */
export function Subpage({
  title,
  description,
  leading,
  busy = false,
  onBack,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  /** While something is being saved, there is no way out. */
  busy?: boolean;
  onBack: () => void;
  children: ReactNode;
}) {
  const context = useContext(SubpageHost);
  const host = context?.host;
  const back = context?.back;
  const page = useRef<HTMLDivElement>(null);
  // Read while rendering: a form takes the focus before the effects here run.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    if (!back) return;
    back.current = () => busy || onBack();
    return () => {
      back.current = null;
    };
  }, [back, busy, onBack]);
  useLayoutEffect(() => {
    const scroller = host?.parentElement;
    if (!scroller) return;
    const before = scroller.scrollTop;
    scroller.scrollTop = 0;
    if (!page.current?.contains(document.activeElement)) {
      page.current?.querySelector("button")?.focus({ preventScroll: true });
    }
    return () => {
      requestAnimationFrame(() => {
        scroller.scrollTop = before;
      });
    };
  }, [host]);
  useEffect(() => {
    const scroller = host?.parentElement;
    // A dialog notices first that the focus is gone, and takes it.
    return () => {
      setTimeout(() => {
        const lost = document.activeElement?.matches("body, [role=dialog]") ?? true;
        if (!lost) return;
        const next = opener?.isConnected ? opener : scroller?.querySelector("button:enabled");
        if (next instanceof HTMLElement) next.focus({ preventScroll: true });
      }, 60);
    };
  }, [host, opener]);

  if (!context) {
    return (
      <Dialog open onOpenChange={(open) => !open && !busy && onBack()}>
        <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-[440px]">
          <DialogHeader className="flex-row items-start gap-3 pe-8">
            {leading}
            <div className="min-w-0 flex-1">
              <DialogTitle>{title}</DialogTitle>
              {description ? <DialogDescription>{description}</DialogDescription> : null}
            </div>
          </DialogHeader>
          <PlainForms value={true}>{children}</PlainForms>
        </DialogContent>
      </Dialog>
    );
  }
  if (!host) return null;
  return createPortal(
    <div ref={page} className="animate-page space-y-6">
      <header className="flex items-start gap-3 ps-1 pe-4">
        <Button
          type="button"
          variant="round"
          size="icon"
          aria-label="Back"
          disabled={busy}
          onClick={onBack}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </Button>
        {leading}
        <div className="min-w-0 flex-1">
          <h2 className="flex min-h-8 items-center text-heading3 font-semibold wrap-anywhere">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-body-sm text-ink-secondary wrap-anywhere">{description}</p>
          ) : null}
        </div>
      </header>
      {children}
    </div>,
    host,
  );
}

import { Check, Copy } from "lucide-react";
import { memo, type ReactNode, useId, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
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

export function isWebAddress(href: string): boolean {
  return URL.canParse(href) && ["https:", "http:"].includes(new URL(href).protocol);
}

function CodeBlock({ children }: { children: ReactNode }) {
  const code = useRef<HTMLPreElement>(null);
  const [copied, copy] = useCopy();
  return (
    <div className="code-block group/code">
      <pre ref={code} className="thin-scroll">
        {children}
      </pre>
      <Button
        variant="floating"
        size="icon-xs"
        aria-label={copied ? "Copied" : "Copy code"}
        className={`absolute end-2 top-1.5 focus-visible:opacity-100 [@media(hover:none)]:hidden ${copied ? "" : "opacity-0 group-hover/code:opacity-100"}`}
        onClick={() => copy(code.current?.textContent?.trimEnd() ?? "")}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

/** The same question where a dialog is open already, at its lower edge instead of on top of it. */
function LinkQuestion({ link, onClose }: { link: string; onClose: () => void }) {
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
            Open this link?
          </p>
          <p
            id={`${id}-link`}
            className="thin-scroll max-h-28 overflow-y-auto text-body-sm break-all text-ink-secondary"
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
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: "sm" })}
            onClick={onClose}
          >
            <span className="max-w-40 truncate">Open {new URL(link).host}</span>
          </a>
        </div>
      </fieldset>
    </div>
  );
}

/**
 * Bots read pages and files that other people wrote, so a link in a reply may be a trap that
 * carries private text in its address. The owner sees the whole address before it opens.
 */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const [link, setLink] = useState<string | null>(null);
  const [inDialog, setInDialog] = useState(false);
  return (
    <>
      <div className="markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href = "", children }) =>
              isWebAddress(href) ? (
                <a
                  href={href}
                  rel="noreferrer"
                  onClick={(event) => {
                    event.preventDefault();
                    setInDialog(event.currentTarget.closest("[role=dialog]") !== null);
                    setLink(href);
                  }}
                  onAuxClick={(event) => event.preventDefault()}
                >
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              ),
            table: ({ children }) => (
              <div className="table-card thin-scroll">
                <table>{children}</table>
              </div>
            ),
            pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
            // Loading a remote picture would already send its address out.
            img: ({ alt, src }) => <span>[Picture: {alt || src || "no description"}]</span>,
          }}
        >
          {text}
        </ReactMarkdown>
        {link && !inDialog ? (
          <AlertDialog open onOpenChange={(open) => !open && setLink(null)}>
            <AlertDialogContent className="sm:max-w-md">
              <AlertDialogHeader className="place-items-start text-left">
                <AlertDialogTitle>Open this link?</AlertDialogTitle>
                <AlertDialogDescription className="max-h-60 overflow-y-auto break-all text-left text-foreground">
                  {link}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants()}
                  onClick={() => setLink(null)}
                >
                  Open {new URL(link).host}
                </a>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : null}
      </div>
      {link && inDialog ? <LinkQuestion link={link} onClose={() => setLink(null)} /> : null}
    </>
  );
});

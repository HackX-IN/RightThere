import { memo, useState } from "react";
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
import { buttonVariants } from "../ui/button.tsx";

export function isWebAddress(href: string): boolean {
  return URL.canParse(href) && ["https:", "http:"].includes(new URL(href).protocol);
}

/**
 * Bots read pages and files that other people wrote, so a link in a reply may be a trap that
 * carries private text in its address. The owner sees the whole address before it opens.
 */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const [link, setLink] = useState<string | null>(null);
  return (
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
          pre: ({ children }) => (
            <div className="code-block">
              <pre className="thin-scroll">{children}</pre>
            </div>
          ),
          // Loading a remote picture would already send its address out.
          img: ({ alt, src }) => <span>[Picture: {alt || src || "no description"}]</span>,
        }}
      >
        {text}
      </ReactMarkdown>
      {link ? (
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
  );
});

import { FileCode2, FileText, Table2 } from "lucide-react";
import { Fragment, memo, useState } from "react";
import { parseCsv } from "../lib/csv.ts";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog.tsx";
import { CsvTable } from "./artifact.tsx";
import { CodeCard } from "./code-card.tsx";
import { ownParts, ownPieces } from "./file-blocks.ts";
import { FileCard } from "./file-card.tsx";
import { Markdown } from "./markdown.tsx";
import { LinkQuestions, OutsideLink } from "./outside-link.tsx";

/** What the owner typed, as they typed it. Only code, links and lists look a little nicer. */
export const OwnText = memo(function OwnText({ text }: { text: string }) {
  return (
    <LinkQuestions>
      <div className="own-text">
        {ownParts(text).map((part, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a sent message never change.
          <Fragment key={index}>
            {"text" in part ? (
              <Lines text={part.text} />
            ) : "file" in part ? (
              <TextFile name={part.file} content={part.content} />
            ) : (
              <CodeCard source={part.code} language={part.language} />
            )}
          </Fragment>
        ))}
      </div>
    </LinkQuestions>
  );
});

const ITEM = /^\s*([-*•]|\d{1,3}[.)])\s+(?=\S)/;

function Lines({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div>
      {lines.map((line, index) => {
        // A single line that starts with a dash may as well be a pause or a minus.
        const beside = [lines[index - 1], lines[index + 1]].some((other) => ITEM.test(other ?? ""));
        const [start = "", mark = ""] = (beside && ITEM.exec(line)) || [];
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a sent message never change.
          <Fragment key={index}>
            {mark ? (
              <span className="own-item">
                <span className="own-mark">{/\d/.test(mark) ? mark : "•"}</span>
                <span className="min-w-0">
                  <Pieces line={line.slice(start.length)} />
                </span>
              </span>
            ) : (
              <>
                <Pieces line={line} />
                {index < lines.length - 1 && !(ITEM.test(lines[index + 1] ?? "") && line)
                  ? "\n"
                  : null}
              </>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function Pieces({ line }: { line: string }) {
  return ownPieces(line).map((piece, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a sent message never change.
    <Fragment key={index}>
      {"link" in piece ? (
        <OutsideLink href={piece.link}>{piece.link}</OutsideLink>
      ) : "code" in piece ? (
        <code>{piece.code}</code>
      ) : (
        piece.text
      )}
    </Fragment>
  ));
}

function TextFile({ name, content }: { name: string; content: string }) {
  const [open, setOpen] = useState(false);
  const ending = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? "";
  const lines = content.split("\n").length;
  const icon = ending === "csv" ? Table2 : /^(md|txt|log|)$/.test(ending) ? FileText : FileCode2;
  return (
    <div className="my-1.5">
      <FileCard
        icon={icon}
        name={name}
        detail={`${ending ? ending.toUpperCase() : "Text"} · ${lines} ${lines === 1 ? "line" : "lines"}`}
        label={`Open ${name}`}
        onClick={() => setOpen(true)}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(88vh,900px)] w-[min(820px,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
          <DialogTitle className="shrink-0 truncate border-b border-edge py-5 ps-5 pe-14 text-body font-medium">
            {name}
          </DialogTitle>
          <div className="min-h-0 flex-1 overflow-auto">
            {ending === "csv" ? (
              <CsvTable rows={parseCsv(content)} />
            ) : ending === "md" ? (
              <div className="p-6 text-body-lg">
                <Markdown text={content} />
              </div>
            ) : (
              <div className="markdown p-4">
                <CodeCard source={content} language={ending} whole />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

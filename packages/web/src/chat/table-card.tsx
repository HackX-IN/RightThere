import { Check, Copy, Download } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { safeCell, toCsv } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import { Button } from "../ui/button.tsx";
import { FoldButton } from "./code-card.tsx";
import { Sideways } from "./sideways.tsx";
import { useCopy } from "./use-copy.ts";

/** A smaller table is read at a glance and needs no line of its own for buttons. */
const BAR_FROM = 5;
/** The stylesheet hides the rows after the twelfth. */
const FOLDS_FROM = 20;

const escaped = (text: string) =>
  text.replace(/[&<>]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign] ?? sign);

/** The same rows as text and as cells. */
export function tableCopy(rows: string[][]): [text: string, html: string] {
  const safe = rows.map((row) => row.map((cell) => safeCell(cell.replace(/\s+/g, " ").trim())));
  const cells = safe.map(
    (row) => `<tr>${row.map((cell) => `<td>${escaped(cell)}</td>`).join("")}</tr>`,
  );
  return [safe.map((row) => row.join("\t")).join("\n"), `<table>${cells.join("")}</table>`];
}

export function TableCard({ rows, children }: { rows: number; children: ReactNode }) {
  const table = useRef<HTMLTableElement>(null);
  const [copied, copy] = useCopy();
  const [open, setOpen] = useState(false);
  const read = () =>
    [...(table.current?.rows ?? [])].map((row) =>
      [...row.cells].map((cell) => cell.textContent.trim()),
    );
  const folds = rows > FOLDS_FROM;
  const large = rows >= BAR_FROM;
  return (
    <div className="rich-card group/table">
      <Sideways label="Table">
        <table ref={table} data-folded={folds && !open ? "" : undefined}>
          {children}
        </table>
      </Sideways>
      {folds ? (
        <FoldButton
          open={open}
          onToggle={() => setOpen(!open)}
        >{`Show all ${rows} rows`}</FoldButton>
      ) : null}
      {large ? (
        <div className="rich-bar rich-bar-end">
          <span className="me-auto tabular-nums">{rows} rows</span>
          <Button variant="ghost" size="xs" onClick={() => copy(...tableCopy(read()))}>
            {copied ? <Check className="text-success" /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            // The mark at the start tells Excel how the letters are written.
            onClick={() => saveFile("table.csv", `\uFEFF${toCsv(read())}`, "text/csv")}
          >
            <Download />
            Save as CSV
          </Button>
        </div>
      ) : (
        <Button
          variant="floating"
          size="icon-xs"
          aria-label={copied ? "Copied" : "Copy table"}
          className={`absolute end-2 top-2 focus-visible:opacity-100 [@media(hover:none)]:hidden ${copied ? "" : "opacity-0 group-hover/table:opacity-100"}`}
          onClick={() => copy(...tableCopy(read()))}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      )}
    </div>
  );
}

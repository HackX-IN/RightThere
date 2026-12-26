// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import {
  ChartColumn,
  Check,
  Code2,
  Copy,
  Download,
  FileText,
  type LucideIcon,
  Pencil,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { memo, useRef, useState } from "react";
import { type Artifact, api, errorText, useArtifacts, useSave } from "../lib/api.ts";
import { chartRows, parseChart } from "../lib/chart-data.ts";
import { parseCsv, toCsv } from "../lib/csv.ts";
import { saveFile } from "../lib/save-file.ts";
import { plainLines } from "../notices/words.ts";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../ui/dialog.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { Chart } from "./chart.tsx";
import { CardFace } from "./file-card.tsx";
import { Markdown } from "./markdown.tsx";
import { useCopy } from "./use-copy.ts";

const KINDS: Record<
  Artifact["kind"],
  { icon: LucideIcon; label: string; extension: string; type: string }
> = {
  document: { icon: FileText, label: "Document", extension: "md", type: "text/markdown" },
  table: { icon: Table2, label: "Table", extension: "csv", type: "text/csv" },
  chart: { icon: ChartColumn, label: "Chart", extension: "json", type: "application/json" },
  html: { icon: Code2, label: "Web page", extension: "html", type: "text/html" },
};

function download({ title, content, kind }: Artifact): void {
  const { extension, type } = KINDS[kind];
  const name = title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "artifact";
  // Spreadsheets run formulas, and the mark at the start tells Excel how the letters are written.
  const text = kind === "table" ? `\uFEFF${toCsv(parseCsv(content))}` : content;
  saveFile(`${name}.${extension}`, text, type);
}

export function ArtifactCard({ artifact, wide }: { artifact: Artifact; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const { icon, label } = KINDS[artifact.kind];
  return (
    <>
      <div
        className={`flex max-w-full flex-col overflow-hidden rounded-xl bg-app text-start text-ink inset-ring-[0.5px] inset-ring-ink/15 ${wide ? "w-full" : "w-80"}`}
      >
        <div className="flex">
          <button
            type="button"
            aria-label={`Open ${artifact.title}`}
            onClick={() => setOpen(true)}
            className="min-w-0 flex-1 px-3 py-2.5 text-start outline-none hover:bg-ink/[0.04] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <CardFace icon={icon} name={artifact.title} detail={label} />
          </button>
          <IconTooltip label="Download">
            <IconTooltip label={`Download ${artifact.title}`}>
              <button
                type="button"
                aria-label={`Download ${artifact.title}`}
                onClick={() => download(artifact)}
                className="grid w-12 shrink-0 place-items-center text-ink-secondary outline-none hover:bg-ink/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <Download size={17} strokeWidth={1.8} />
              </button>
            </IconTooltip>
          </IconTooltip>
        </div>
        {wide ? null : <Glimpse artifact={artifact} onOpen={() => setOpen(true)} />}
      </div>
      {open ? <ArtifactDialog artifact={artifact} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The first look at what is inside. The button above opens the same for keyboard and reader. */
const Glimpse = memo(
  function Glimpse({ artifact, onOpen }: { artifact: Artifact; onOpen: () => void }) {
    const inside = glimpse(artifact);
    if (!inside) return null;
    // Hidden from readers and keys, which have the button above for the same thing.
    return (
      <div
        aria-hidden="true"
        onClick={onOpen}
        className="cursor-pointer border-t-[0.5px] border-edge hover:bg-ink/[0.02]"
      >
        <div className="pointer-events-none">{inside}</div>
      </div>
    );
  },
  (before, after) =>
    before.artifact.kind === after.artifact.kind &&
    before.artifact.content === after.artifact.content,
);

function glimpse({ kind, content, title }: Artifact) {
  if (kind === "chart") {
    const data = parseChart(content);
    return data ? (
      <div className="px-4 py-3">
        <Chart data={data} title={title} bare />
      </div>
    ) : null;
  }
  if (kind === "table") {
    const rows = parseCsv(content.slice(0, 2000))
      .slice(0, 4)
      .map((row) => row.slice(0, 3));
    return rows.length > 1 ? (
      <table className="my-1 w-full table-fixed text-label [&_td]:truncate [&_td]:px-4 [&_td]:py-1.5">
        <tbody>
          {rows.map((row, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no other name.
            <tr key={at} className={at ? "text-ink-secondary" : "font-medium"}>
              {row.map((cell, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells have no other name.
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    ) : null;
  }
  if (kind === "document") {
    const lines = plainLines(content.slice(0, 2000)).slice(0, 4);
    // A document that is mostly a script shows the script: its few words say nothing by themselves.
    const code = /^```[^\n]*\n([\s\S]*?)(?:^```|$(?![\s\S]))/m.exec(content.slice(0, 2000))?.[1];
    if (code && lines.join(" ").length < 60)
      return (
        <pre className="mx-4 my-2.5 line-clamp-3 overflow-hidden font-mono text-label text-ink-secondary">
          {code.trim()}
        </pre>
      );
    return lines.length > 0 ? (
      <p className="mx-4 my-2.5 line-clamp-3 text-body-sm text-ink-secondary">{lines.join(" ")}</p>
    ) : null;
  }
  return null;
}

function ArtifactDialog({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const [copied, copy] = useCopy();
  const [deleting, setDeleting] = useState(false);
  const [source, setSource] = useState(false);
  const remove = useSave(() => api.artifacts.delete({ id: artifact.id }), onClose);
  /** What the owner is writing, or null while only reading. */
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSave(
    (content: string) => api.artifacts.edit({ id: artifact.id, content }),
    () => setDraft(null),
  );
  const all = useArtifacts(artifact.threadId);
  // Only the newest version reaches the bot, so only that one can be changed.
  const editable =
    (artifact.kind === "document" || artifact.kind === "table") &&
    !all.data?.some(
      (other) => other.title === artifact.title && other.messageId > artifact.messageId,
    );
  const stopEditing = () => {
    setDraft(null);
    save.reset();
  };
  const action = "rounded-full text-ink-secondary";
  const dirty = draft !== null && draft !== artifact.content;
  const [discarding, setDiscarding] = useState<"stop" | "close" | null>(null);
  const discard = () => {
    setDiscarding(null);
    if (discarding === "close") onClose();
    else stopEditing();
  };
  const { icon: Icon, label } = KINDS[artifact.kind];
  return (
    <Dialog
      open
      // Escape or a click outside must not throw away what was typed.
      onOpenChange={(open) => !open && (dirty ? setDiscarding("close") : onClose())}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(90vh,960px)] w-[min(1040px,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
      >
        <header className="shrink-0 border-b border-edge">
          <ConfirmInline
            tight
            asking={deleting || discarding !== null}
            question={discarding ? "Discard your changes?" : `Delete "${artifact.title}"?`}
            description={discarding ? "What you typed is lost." : "It is deleted for good."}
            confirmLabel={discarding ? "Discard" : "Delete"}
            className="ps-5 pe-3"
            busy={remove.isPending}
            failed={remove.isError}
            onCancel={() => {
              setDeleting(false);
              setDiscarding(null);
            }}
            onConfirm={() => (discarding ? discard() : remove.mutate(undefined))}
          >
            <div className="flex h-16 items-center gap-1 ps-4 pe-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink/[0.06] text-ink-secondary">
                <Icon aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1 ps-2">
                <DialogTitle className="truncate text-body font-medium text-foreground">
                  {artifact.title}
                </DialogTitle>
                <p className="truncate text-label text-ink-tertiary">{about(artifact)}</p>
              </div>
              {draft !== null ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => (dirty ? setDiscarding("stop") : stopEditing())}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={save.isPending || !draft.trim() || draft === artifact.content}
                    onClick={() => save.mutate(draft)}
                  >
                    Save
                  </Button>
                </>
              ) : null}
              {editable && draft === null ? (
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className={action}
                  aria-label="Edit"
                  onClick={() => setDraft(artifact.content)}
                >
                  <Pencil />
                </Button>
              ) : null}
              <fieldset
                disabled={draft !== null}
                className="me-1 flex rounded-full bg-ink/[0.06] p-0.5 disabled:opacity-50"
              >
                <legend className="sr-only">View</legend>
                {[false, true].map((asSource) => (
                  <button
                    key={String(asSource)}
                    type="button"
                    aria-pressed={source === asSource}
                    onClick={() => setSource(asSource)}
                    className="press h-7 rounded-full px-3 text-label text-ink-secondary outline-none focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-dialog aria-pressed:text-ink aria-pressed:shadow-sm"
                  >
                    {asSource ? "Source" : "Preview"}
                  </button>
                ))}
              </fieldset>
              <Button
                variant="ghost"
                size="icon-lg"
                className={action}
                aria-label={copied ? "Copied" : "Copy"}
                onClick={() => copy(artifact.content)}
              >
                {copied ? <Check /> : <Copy />}
              </Button>
              <Button
                variant="ghost"
                size="icon-lg"
                className={action}
                aria-label="Download"
                onClick={() => download(artifact)}
              >
                <Download />
              </Button>
              <Button
                variant="destructive-ghost"
                size="icon-lg"
                className="rounded-full"
                aria-label="Delete"
                disabled={draft !== null}
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
              </Button>
              <DialogClose
                aria-label="Close"
                render={<Button variant="ghost" size="icon-lg" className={action} />}
              >
                <X />
              </DialogClose>
            </div>
          </ConfirmInline>
        </header>
        <section aria-label={label} className="min-h-0 flex-1 overflow-auto bg-ink/[0.03]">
          {draft !== null ? (
            <div className="flex h-full flex-col gap-2 p-4">
              {save.isError ? (
                <p role="alert" className="text-body-sm text-danger">
                  {errorText(save.error, "Could not save it.")}
                </p>
              ) : null}
              <Textarea
                aria-label={`Edit ${artifact.title}`}
                autoFocus
                spellCheck={artifact.kind === "document"}
                className="min-h-0 flex-1 resize-none bg-dialog font-mono text-body-sm"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
          ) : source ? (
            <Source text={artifact.content} />
          ) : (
            <Preview artifact={artifact} />
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}

/** What it is, and how much of it there is. */
function about({ kind, content }: Artifact): string {
  const { label } = KINDS[kind];
  const count = (amount: number, one: string) => `${amount} ${one}${amount === 1 ? "" : "s"}`;
  if (kind === "document") {
    return `${label} · ${count(content.split(/\s+/).filter(Boolean).length, "word")}`;
  }
  if (kind === "table") {
    return `${label} · ${count(Math.max(parseCsv(content).length - 1, 0), "row")}`;
  }
  return label;
}

function Source({ text }: { text: string }) {
  return (
    <ol className="min-h-full py-4 font-mono text-body-sm">
      {text.split("\n").map((line, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines never move.
        <li key={at} className="flex gap-4 px-5">
          <span aria-hidden="true" className="w-8 shrink-0 text-end text-ink-tertiary select-none">
            {at + 1}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{line}</span>
        </li>
      ))}
    </ol>
  );
}

/** A sheet of paper on the desk: what the bot made, apart from the window around it. */
const SHEET = "mx-auto w-full rounded-2xl bg-dialog shadow-sm inset-ring-[0.5px] inset-ring-ink/10";

function Preview({ artifact: { kind, content, title } }: { artifact: Artifact }) {
  if (kind === "html") return <HtmlPreview html={content} title={title} />;
  if (kind === "table") {
    return (
      <div className="p-4 sm:p-8">
        <div className={`${SHEET} max-w-[880px] overflow-x-auto py-2`}>
          <CsvTable rows={parseCsv(content)} />
        </div>
      </div>
    );
  }
  if (kind === "chart") {
    const data = parseChart(content);
    return (
      <div className="p-4 sm:p-8">
        <div className={`${SHEET} max-w-[880px] space-y-8 p-6 sm:p-8`}>
          {data ? (
            <>
              <Chart data={data} title={title} />
              <CsvTable rows={chartRows(data)} />
            </>
          ) : (
            <>
              <p className="text-body text-ink-secondary">
                This chart can't be drawn. Here is what the bot wrote.
              </p>
              <pre className="whitespace-pre-wrap text-body-sm wrap-anywhere">{content}</pre>
            </>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="p-4 sm:p-8">
      <article
        className={`artifact-page ${SHEET} max-w-[760px] px-6 py-8 text-body-lg sm:px-12 sm:py-12`}
      >
        <Markdown text={content} />
      </article>
    </div>
  );
}

export function CsvTable({ rows }: { rows: string[][] }) {
  const [head = [], ...body] = rows;
  return (
    <table className="w-full border-collapse text-body tabular-nums [&_:is(th,td)]:px-4 [&_:is(th,td)]:py-2.5 [&_:is(th,td):first-child]:ps-5 [&_:is(th,td):last-child]:pe-5">
      <thead className="sticky top-0 bg-dialog">
        <tr>
          {head.map((cell, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: columns never move.
            <th key={index} className="border-b border-edge text-start font-medium">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((row, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows never move.
          <tr key={at} className="border-b border-edge last:border-0">
            {row.map((cell, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: columns never move.
              <td key={index}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The server's viewer page gives the frame an origin of its own and no network. */
function HtmlPreview({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const sent = useRef(false);
  return (
    <iframe
      ref={frame}
      title={title}
      src="/viewer"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={() => {
        if (sent.current) return;
        sent.current = true;
        // The frame has no origin that could be named here.
        frame.current?.contentWindow?.postMessage(html, "*");
      }}
      className="size-full border-0 bg-white [color-scheme:light]"
    />
  );
}

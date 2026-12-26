import { FileText, X } from "lucide-react";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import type { Attached } from "./attachments.ts";

export function AttachmentTray({
  files,
  onRemove,
}: {
  files: Attached[];
  onRemove: (id: string) => void;
}) {
  if (files.length === 0) return null;
  return (
    <ul aria-label="Added to this message" className="flex flex-wrap gap-2 px-1 pt-1 pb-2.5">
      {files.map(({ id, file, preview }) => (
        <li key={id} className="group/file relative animate-msg-in">
          {preview ? (
            <img
              src={preview}
              alt={file.name}
              className="size-16 rounded-xl border-[0.5px] border-ink/10 object-cover"
            />
          ) : (
            <span className="flex h-16 max-w-52 items-center gap-2.5 rounded-xl border-[0.5px] border-ink/10 bg-ink/[0.04] ps-2.5 pe-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-danger/15 text-danger">
                <FileText aria-hidden="true" size={18} strokeWidth={1.75} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-body-sm font-medium text-ink">
                  {file.name}
                </span>
                <span className="block text-label text-ink-secondary">
                  {kindOf(file.name)} · {size(file.size)}
                </span>
              </span>
            </span>
          )}
          <IconTooltip label={`Remove ${file.name}`}>
            <button
              type="button"
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(id)}
              className="absolute -end-1.5 -top-1.5 grid size-6 place-items-center rounded-full border-[0.5px] border-ink/10 bg-menu text-ink shadow-popover outline-none hover:bg-menu-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <X aria-hidden="true" size={13} strokeWidth={2.2} />
            </button>
          </IconTooltip>
        </li>
      ))}
    </ul>
  );
}

/** "PDF", "DOCX" and so on, from the end of the name. */
export const kindOf = (name: string) =>
  /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1]?.toUpperCase() ?? "File";

export const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

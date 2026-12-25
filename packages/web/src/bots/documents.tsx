import { useQuery } from "@tanstack/react-query";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { size } from "../chat/attachment-tray.tsx";
import { FILE_ENDINGS } from "../chat/attachments.ts";
import { api, type Bot, errorText, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";

const AT_ONCE = 5;

/** What the owner gave this bot to read when a task needs it. */
export function Documents({ bot }: { bot: Bot }) {
  const documents = useQuery({
    queryKey: ["documents", bot.id],
    queryFn: () => api.documents.list({ botId: bot.id }),
  });
  // The server takes a handful at a time, so many are sent in turns.
  const add = useSave(async (files: File[]) => {
    for (let at = 0; at < files.length; at += AT_ONCE) {
      await api.documents.add({ botId: bot.id, files: files.slice(at, at + AT_ONCE) });
    }
  });
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const remove = useSave(
    (id: string) => api.documents.remove({ id }),
    () => setRemoving(null),
  );
  const picker = useRef<HTMLInputElement>(null);
  return (
    <section aria-label="Documents">
      <div className="mb-1.5 flex min-h-7 items-center justify-between ps-4 pe-1.5">
        <SectionHeading variant="label">Documents</SectionHeading>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Add a document"
          disabled={add.isPending}
          onClick={() => picker.current?.click()}
        >
          <Plus className="size-4" />
        </Button>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={FILE_ENDINGS}
          aria-label="Documents to add"
          onChange={({ target }) => {
            const files = [...(target.files ?? [])];
            target.value = "";
            if (files.length > 0) add.mutate(files);
          }}
        />
      </div>
      {add.isError || remove.isError ? (
        <p role="alert" className="mb-1.5 px-4 text-body-sm text-danger">
          {errorText(add.error ?? remove.error, "Could not save that change.")}
        </p>
      ) : null}
      {removing ? (
        <ConfirmInline
          asking
          question={`Remove "${removing.name}"?`}
          description={`${bot.name} can no longer read it.`}
          confirmLabel="Remove"
          className="mb-1.5 px-4"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing.id)}
        >
          {null}
        </ConfirmInline>
      ) : null}
      {documents.data?.length ? (
        <ul className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
          {documents.data.map((document) => (
            <li key={document.id} className="flex items-center gap-2.5 py-2 ps-3.5 pe-2">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-tertiary" />
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate text-body">
                  {document.name}
                </span>
                <span className="block text-label text-ink-tertiary">
                  {size(document.size)}
                  {document.cut ? " · only the start is kept" : ""}
                </span>
              </span>
              <Button
                variant="destructive-ghost"
                size="icon-xs"
                aria-label={`Remove ${document.name}`}
                disabled={remove.isPending}
                onClick={() => {
                  add.reset();
                  setRemoving(document);
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 text-body-sm text-ink-secondary">
          {documents.isPending
            ? "Loading…"
            : documents.isError
              ? "Could not load the documents."
              : `Add text, Word or Excel files that ${bot.name} should be able to look things up in.`}
        </p>
      )}
    </section>
  );
}

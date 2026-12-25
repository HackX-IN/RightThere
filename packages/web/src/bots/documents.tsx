import { useQuery } from "@tanstack/react-query";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useRef } from "react";
import { size } from "../chat/attachment-tray.tsx";
import { FILE_ENDINGS } from "../chat/attachments.ts";
import { api, type Bot, errorText, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";

/** What the owner gave this bot to read when a task needs it. */
export function Documents({ bot }: { bot: Bot }) {
  const documents = useQuery({
    queryKey: ["documents", bot.id],
    queryFn: () => api.documents.list({ botId: bot.id }),
  });
  const add = useSave((files: File[]) => api.documents.add({ botId: bot.id, files }));
  const remove = useSave((id: string) => api.documents.remove({ id }));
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
                onClick={() => remove.mutate(document.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 text-body-sm text-ink-secondary">
          {documents.isError
            ? "Could not load the documents."
            : `Add text, Word or Excel files that ${bot.name} should be able to look things up in.`}
        </p>
      )}
    </section>
  );
}

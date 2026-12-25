import { useQuery } from "@tanstack/react-query";
import { Download, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Message } from "../lib/api.ts";
import { cn } from "../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { size } from "./attachment-tray.tsx";

type Sent = Message["files"][number];

/** An address that shows the file. It needs the access key, so a plain address would not do. */
function useFile(id: string, wanted = true): { url: string | undefined; failed: boolean } {
  const { data, isError } = useQuery({
    queryKey: ["file", id],
    queryFn: () => api.messages.file({ id }),
    enabled: wanted,
    gcTime: 60_000,
  });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!data) return;
    const made = URL.createObjectURL(data);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [data]);
  return { url, failed: isError };
}

export function SentFiles({ files, spaced }: { files: Sent[]; spaced: boolean }) {
  return (
    <div
      className={cn("flex max-w-[min(35rem,80%)] flex-wrap justify-end gap-2", spaced && "mb-1.5")}
    >
      {files.map((file) =>
        file.type.startsWith("image/") ? (
          <Photo key={file.id} file={file} alone={files.length === 1} />
        ) : (
          <Paper key={file.id} file={file} />
        ),
      )}
    </div>
  );
}

function Photo({ file, alone }: { file: Sent; alone: boolean }) {
  const { url, failed } = useFile(file.id);
  const [open, setOpen] = useState(false);
  const box = alone ? "h-52 min-w-28 max-w-full" : "size-32";
  if (!url) {
    return (
      <span className={cn("grid place-items-center rounded-2xl bg-ink/[0.06]", box)}>
        {failed ? (
          <span className="px-3 text-body-sm text-ink-secondary">Photo not found</span>
        ) : (
          <Spinner className="text-ink-tertiary" />
        )}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label={`Open ${file.name}`}
        onClick={() => setOpen(true)}
        className="press overflow-hidden rounded-2xl border-[0.5px] border-ink/10 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <img src={url} alt="" className={cn("object-cover", box)} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-fit max-w-[calc(100%-2rem)] gap-3 p-3 sm:max-w-[min(64rem,calc(100%-4rem))]">
          <DialogTitle className="truncate ps-2 pe-10 pt-1.5 text-body font-medium">
            {file.name}
          </DialogTitle>
          <img
            src={url}
            alt={file.name}
            className="max-h-[76vh] w-auto max-w-full justify-self-center rounded-xl object-contain"
          />
          <Button
            variant="secondary"
            size="sm"
            className="justify-self-end"
            nativeButton={false}
            render={<a href={url} download={file.name} />}
          >
            <Download />
            Save
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Paper({ file }: { file: Sent }) {
  const [wanted, setWanted] = useState(false);
  const { url, failed } = useFile(file.id, wanted);
  useEffect(() => {
    if (!wanted || !url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setWanted(false);
  }, [wanted, url, file.name]);
  return (
    <button
      type="button"
      aria-label={`Save ${file.name}`}
      onClick={() => setWanted(true)}
      className="press flex max-w-64 items-center gap-2.5 rounded-2xl border-[0.5px] border-ink/10 bg-ink/[0.04] p-2.5 pe-4 text-start outline-none hover:bg-ink/[0.07] focus-visible:outline-2 focus-visible:outline-focus"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger/15 text-danger">
        <FileText aria-hidden="true" size={19} strokeWidth={1.75} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-body font-medium text-ink">{file.name}</span>
        <span className="block text-label text-ink-secondary">
          {failed ? "Could not be opened" : `PDF · ${size(file.size)}`}
        </span>
      </span>
    </button>
  );
}

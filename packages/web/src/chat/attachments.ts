import { useQueries } from "@tanstack/react-query";
import { type Bot, modelsOf } from "../lib/api.ts";

type Accepts = "image" | "pdf";
export const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
/** Larger pictures cost more of the owner's allowance and tell a model nothing more. */
const MAX_SIDE = 2048;
const MAX_PNG_BYTES = 2 * 1024 * 1024;

export interface Attached {
  id: string;
  file: File;
  /** A "file" is one whose words the server takes out, so every model can read it. */
  kind: Accepts | "file";
  /** Shows a picture before it is sent. */
  preview?: string;
}

/** Kept while the owner looks at another chat. Files do not fit in the storage of drafts. */
const drafts = new Map<string, Attached[]>();
export const filesOf = (threadId: string) => drafts.get(threadId) ?? [];
export const keepFiles = (threadId: string, files: Attached[]) => {
  if (files.length > 0) drafts.set(threadId, files);
  else drafts.delete(threadId);
};
export const letGo = ({ preview }: Attached) => {
  if (preview) URL.revokeObjectURL(preview);
};

/** What at least one bot of the chat can look at. The server tells the others what they miss. */
export function useAccepts(members: Bot[]): Record<Accepts, boolean> {
  return useQueries({
    queries: [...new Set(members.map(({ engine }) => engine))].map(modelsOf),
    combine: (lists) => {
      const models = lists.flatMap(({ data }) => data ?? []);
      const can = (kind: Accepts) =>
        members.some(({ model }) => {
          const accepts = models.find(({ id }) => id === model)?.accepts;
          // A server of the owner's own does not say, so the owner may try.
          return !accepts || accepts.includes(kind);
        });
      return { image: can("image"), pdf: can("pdf") };
    },
  });
}

/** A file to send beside the message, or what is wrong with it. */
export type Prepared = { attached: Attached } | { problem: string };

export async function prepare(file: File): Promise<Prepared> {
  const name = file.name.replace(/[\n`]/g, " ").slice(0, 120) || "file";
  if (file.type === "application/pdf" || /\.pdf$/i.test(name)) {
    if (file.size > MAX_BYTES) return { problem: `${name} is larger than 10 MB.` };
    return { attached: { id: crypto.randomUUID(), file, kind: "pdf" } };
  }
  if (file.type.startsWith("image/") && file.type !== "image/svg+xml") return picture(file, name);
  if (file.size > MAX_BYTES) return { problem: `${name} is larger than 10 MB.` };
  // Said at once for a program or an archive. The server checks the whole file.
  if (!/\.(docx|xlsx)$/i.test(name) && (await looksBinary(file))) {
    return { problem: `${name} cannot be read. ${READABLE}` };
  }
  return { attached: { id: crypto.randomUUID(), file, kind: "file" } };
}

const READABLE = "Photos, PDFs, text, Word and Excel files work.";

/** Text has no empty bytes, except when it says at its start that it is UTF-16. */
async function looksBinary(file: File): Promise<boolean> {
  const start = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const wide = (start[0] === 0xff && start[1] === 0xfe) || (start[0] === 0xfe && start[1] === 0xff);
  return !wide && start.includes(0);
}

/** What the file picker offers, beside PDFs. */
export const FILE_ENDINGS =
  "text/*,.txt,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.toml,.ini,.log,.docx,.xlsx,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.h,.cpp,.cs,.php,.sh,.ps1,.sql,.r,.lua,.dart,.vue,.svelte";

/** Drawn again, so that it gets smaller and loses hidden data such as the place it was taken. */
async function picture(file: File, name: string): Promise<Prepared> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(
    () => null,
  );
  if (!bitmap) return { problem: `${name} cannot be opened. Save it as JPEG or PNG first.` };
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const save = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88));
  // Screenshots stay sharp as PNG. A photo would only get large.
  let blob = file.type === "image/jpeg" ? null : await save("image/png");
  if (!blob || blob.size > MAX_PNG_BYTES) {
    if (context) {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    blob = await save("image/jpeg");
  }
  if (!blob) return { problem: `${name} cannot be opened.` };
  const ending = blob.type === "image/png" ? "png" : "jpg";
  const ready = new File([blob], `${name.replace(/\.[^.]*$/, "")}.${ending}`, { type: blob.type });
  return {
    attached: {
      id: crypto.randomUUID(),
      file: ready,
      kind: "image",
      preview: URL.createObjectURL(ready),
    },
  };
}

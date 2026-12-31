import { Sparkles } from "lucide-react";
import { api, errorText, type Message, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";

/** Offers to keep how a longer task was done. Nothing is written or saved without a click. */
export function Learned({
  message: { id, learned },
  onReview,
}: {
  message: Message;
  onReview: (draftId: string) => void;
}) {
  const write = useSave(
    () => api.skills.draft({ messageId: id }),
    (draft) => onReview(draft.id),
  );
  const draft = learned.drafts[0];
  if (!learned.offer && !draft && !write.isPending) return null;
  return (
    <div className="mt-1.5 flex max-w-[35rem] flex-wrap items-center gap-x-2 gap-y-1 px-1 text-label text-ink-secondary">
      <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
      {draft ? "A skill is ready for you to read." : "Save how I did this as a skill?"}
      <Button
        variant="link"
        className="h-auto rounded-sm p-0 text-label"
        disabled={write.isPending}
        onClick={() => (draft ? onReview(draft) : write.mutate(undefined))}
      >
        {write.isPending ? "Writing it down…" : draft ? "Review" : "Write it down"}
      </Button>
      {write.isError ? (
        <span role="alert" className="text-danger">
          {errorText(write.error, "Could not write it down.")}
        </span>
      ) : null}
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { api, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";

const SAYS = {
  asking: {
    title: "Your computer is asking you something",
    text: "RightThere needs its own key from your keychain. Type the password of this computer and choose Allow. Your bots answer right after that.",
  },
  refused: {
    title: "Your saved keys are locked",
    text: "Your bots can chat. Connected apps, Telegram and models with a key of their own need this first.",
  },
  missing: {
    title: "The key to your saved sign-ins is gone",
    text: "It is no longer in the keychain of this computer, so connected apps cannot be reached. Your chats are all here.",
  },
};

/** Says why saved keys cannot be read yet. Shows nothing as long as the system did not have to ask. */
export function KeyLock() {
  const lock = useQuery({ queryKey: ["key-lock"], queryFn: () => api.secrets.lock() }).data;
  const again = useSave(() => api.secrets.unlock());
  if (!lock || lock === "open" || lock === "opening") return null;
  const { title, text } = SAYS[lock];
  return (
    <section
      aria-label={title}
      className="elevated flex w-full animate-rise flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-2.5 text-body-sm"
    >
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning"
      >
        <KeyRound className="size-[18px]" />
      </span>
      <span role="status" className="min-w-0 flex-1 basis-60">
        <span className="block font-semibold">{title}</span>
        <span className="block text-label text-ink-secondary">{text}</span>
      </span>
      {lock === "asking" ? null : (
        <Button size="sm" disabled={again.isPending} onClick={() => again.mutate(undefined)}>
          Ask again
        </Button>
      )}
    </section>
  );
}

import { Hand, MousePointer2, Pause, Play, Square } from "lucide-react";
import { api, errorText, useControl, useSave } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";

const STATES = {
  settling: { icon: Hand, text: "starts when you let go of the mouse and keyboard." },
  acting: {
    icon: MousePointer2,
    text: "is using your mouse and keyboard. Touch either to take over.",
  },
  paused: { icon: Pause, text: "is paused, because you took over. Resume or stop?" },
} as const;

/** Shown in every chat: whoever wants the mouse back should not have to look for the right one. */
export function ControlBar() {
  const { data: control } = useControl();
  const resume = useSave((threadId: string) => api.control.resume({ threadId }));
  const stop = useSave((threadId: string) => api.control.stop({ threadId }));
  if (!control) return null;
  const { icon: Icon, text } = STATES[control.status];
  const paused = control.status === "paused";
  const problem = resume.error ?? stop.error;
  return (
    <section
      aria-label="Your mouse and keyboard"
      className="elevated mb-2 flex flex-wrap items-center gap-3 rounded-2xl p-3 text-ink"
    >
      <span
        aria-hidden="true"
        className={`grid size-9 shrink-0 place-items-center rounded-xl ${paused ? "bg-warning/10 text-warning" : "bg-ink/[0.06] text-ink-secondary"}`}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-48 text-body-sm">
        <p role="status">
          <span className="font-semibold">{control.bot}</span> {text}
        </p>
        <p className="text-ink-tertiary">Pressing Esc twice stops it at once.</p>
        {problem ? (
          <p role="alert" className="text-danger">
            {errorText(problem, "That did not work. Press Esc twice to stop.")}
          </p>
        ) : null}
      </div>
      <div className="ms-auto flex gap-2">
        <Button
          variant="outline"
          className="text-danger"
          disabled={stop.isPending}
          onClick={() => stop.mutate(control.threadId)}
        >
          <Square aria-hidden="true" />
          Stop
        </Button>
        {paused ? (
          <Button disabled={resume.isPending} onClick={() => resume.mutate(control.threadId)}>
            <Play aria-hidden="true" />
            Resume
          </Button>
        ) : null}
      </div>
    </section>
  );
}

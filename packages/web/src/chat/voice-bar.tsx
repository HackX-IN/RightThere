import { ArrowUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText, useSave, useVoice } from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { Spinner } from "../ui/spinner.tsx";
import { clockOf, MAX_SECONDS, type Recording, record } from "../voice/recorder.ts";

const BARS = 48;
const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

/** Takes the place of the text box while the owner speaks. */
export function VoiceBar({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const { data, isError } = useVoice();
  const hearing = data?.hearing;
  if (hearing?.ready) return <Recorder threadId={threadId} onClose={onClose} />;
  return <GetModel hearing={hearing} failed={isError} onClose={onClose} />;
}

const BOX =
  "elevated flex min-h-12 items-center gap-2.5 rounded-[22px] p-2 shadow-composer ring-[0.5px] ring-ink/10";

function GetModel({
  hearing,
  failed,
  onClose,
}: {
  hearing: NonNullable<ReturnType<typeof useVoice>["data"]>["hearing"] | undefined;
  failed: boolean;
  onClose: () => void;
}) {
  const download = useSave(() => api.voice.download({ model: "hearing" }));
  const share = hearing ? hearing.done / hearing.total : 0;
  return (
    <section aria-label="Voice message" className={BOX}>
      <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
        <X />
      </Button>
      <div className="min-w-0 flex-1 py-0.5 text-body-sm text-ink-secondary">
        {failed ? (
          "Could not check the speech model."
        ) : hearing?.loading ? (
          <>
            Downloading, {megabytes(hearing.done)} of {megabytes(hearing.total)} MB
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-ink/10">
              <span
                className="block h-full origin-left rounded-full bg-blue transition-transform duration-500 ease-out"
                style={{ transform: `scaleX(${share})` }}
              />
            </span>
          </>
        ) : (
          hearing?.problem ||
          `Your voice is written down on this computer. That needs a speech model once: ${megabytes(hearing?.total ?? 0)} MB from huggingface.co.`
        )}
      </div>
      {hearing && !hearing.loading ? (
        <Button size="sm" disabled={download.isPending} onClick={() => download.mutate(undefined)}>
          Download
        </Button>
      ) : null}
    </section>
  );
}

function Recorder({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const [levels, setLevels] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState("");
  const [file, setFile] = useState<File>();
  const recording = useRef<Recording>(undefined);
  const box = useRef<HTMLElement>(null);
  const send = useSave((audio: File) => api.messages.sendVoice({ threadId, audio }), onClose);

  useEffect(() => {
    let isGone = false;
    box.current?.focus();
    record((level) => {
      setLevels((now) => [...now.slice(1 - BARS), level]);
      const passed = recording.current?.seconds() ?? 0;
      setSeconds(passed);
      if (passed >= MAX_SECONDS && recording.current) setFile(recording.current.finish());
    }).then(
      (started) => {
        if (isGone) return started.cancel();
        recording.current = started;
      },
      () => setProblem("RightThere may not use the microphone. Allow it, then try again."),
    );
    return () => {
      isGone = true;
      recording.current?.cancel();
    };
  }, []);

  const finish = () => {
    const audio = file ?? recording.current?.finish();
    if (!audio || send.isPending) return;
    setFile(audio);
    send.mutate(audio);
  };
  const error =
    problem || (send.isError ? errorText(send.error, "It was not sent. Try again.") : "");
  return (
    <>
      {error ? (
        <p role="alert" className="mb-2 px-1 text-body-sm text-ink-secondary">
          {error}
        </p>
      ) : null}
      <section
        ref={box}
        tabIndex={-1}
        aria-label="Voice message"
        onKeyDown={(event) => {
          // Once it is on its way it cannot be called back, so the bar does not pretend to.
          if (event.key === "Escape" && !send.isPending) onClose();
          if (event.key === "Enter" && event.target === event.currentTarget) finish();
        }}
        className={`${BOX} outline-none`}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Discard recording"
          disabled={send.isPending}
          onClick={onClose}
        >
          <X />
        </Button>
        {send.isPending ? (
          <span
            role="status"
            className="flex flex-1 items-center gap-2 text-body text-ink-secondary"
          >
            <Spinner /> Writing down what you said…
          </span>
        ) : (
          <>
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full ${file || problem ? "bg-ink/25" : "animate-pulse bg-danger"}`}
            />
            <span role="status" className="sr-only">
              {file || problem ? "Not recording" : "Recording"}
            </span>
            <span className="shrink-0 text-body-sm text-ink tabular-nums">{clockOf(seconds)}</span>
            <span
              aria-hidden="true"
              className="flex h-7 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden"
            >
              {levels.map((level, index) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: the bars move through fixed places.
                  key={index}
                  className="w-[3px] shrink-0 rounded-full bg-ink/45"
                  style={{ height: `${Math.max(12, level * 100)}%` }}
                />
              ))}
            </span>
          </>
        )}
        <Button
          variant="bot"
          size="icon-sm"
          aria-label="Send voice message"
          disabled={send.isPending || (!file && seconds < 0.5)}
          onClick={finish}
        >
          <ArrowUp strokeWidth={2.2} />
        </Button>
      </section>
    </>
  );
}

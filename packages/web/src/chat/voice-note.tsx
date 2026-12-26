import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { barsOf, clockOf, secondsIn } from "../voice/recorder.ts";

const BARS = 36;
const FLAT = Array.from({ length: BARS }, () => 0);

/** What the owner said. The words stand below it, as the bot got them. */
export function VoiceNote({
  size,
  file,
  url,
  failed,
}: {
  size: number;
  file: Blob | undefined;
  url: string | undefined;
  failed: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [bars, setBars] = useState(FLAT);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const length = secondsIn(size);
  useEffect(() => {
    let isGone = false;
    if (file) {
      barsOf(file, BARS).then(
        (found) => isGone || setBars(found),
        () => {},
      );
    }
    return () => {
      isGone = true;
    };
  }, [file]);
  const Icon = playing ? Pause : Play;
  return (
    <div className="user-bubble flex items-center gap-2.5 rounded-[18px] py-2 ps-2 pe-3.5">
      <IconTooltip label={playing ? "Pause" : "Play voice message"}>
        <button
          type="button"
          aria-label={playing ? "Pause" : "Play voice message"}
          disabled={!url}
          onClick={() => {
            if (playing) audio.current?.pause();
            else void audio.current?.play().catch(() => setPlaying(false));
          }}
          className="press grid size-8 shrink-0 place-items-center rounded-full bg-current/15 outline-none focus-visible:outline-2 focus-visible:outline-current"
        >
          <Icon aria-hidden="true" size={14} fill="currentColor" strokeWidth={0} />
        </button>
      </IconTooltip>
      <span aria-hidden="true" className="flex h-7 items-center gap-[2px]">
        {bars.map((level, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the bars never change places.
            key={index}
            className={`w-[2.5px] rounded-full bg-current transition-[height,opacity] duration-200 ${(index + 0.5) / BARS <= at / length ? "" : "opacity-40"}`}
            style={{ height: `${Math.max(12, level * 100)}%` }}
          />
        ))}
      </span>
      <span className="min-w-8 text-label tabular-nums opacity-80">
        {failed ? "Gone" : clockOf(at > 0 ? at : length)}
      </span>
      {/* biome-ignore lint/a11y/useMediaCaption: what was said stands in the message below. */}
      <audio
        ref={audio}
        src={url}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setAt(0)}
        onTimeUpdate={({ currentTarget }) =>
          setAt(currentTarget.ended ? 0 : currentTarget.currentTime)
        }
      />
    </div>
  );
}

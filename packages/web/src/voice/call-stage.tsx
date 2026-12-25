// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import {
  AudioLines,
  Captions,
  LoaderCircle,
  Mic,
  MicOff,
  Minimize2,
  PhoneOff,
  ScrollText,
  Square,
  UserRound,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BotAvatar, type Mood, readLook } from "../bots/avatar.tsx";
import { leave as leaveStage } from "../lib/leave.ts";
import { cn } from "../lib/utils.ts";
import { WindowButtons } from "../shell/window-buttons.tsx";
import { Button } from "../ui/button.tsx";
import type { CallClient, Phase } from "./call-client.ts";
import {
  Elapsed,
  LevelMeter,
  PRESSED,
  STAGE,
  STAGE_ASIDE,
  STAGE_CONTROL,
  STAGE_HEADER,
  STAGE_TITLE,
  Tile,
  Transcript,
} from "./stage.tsx";

const STATUS: Record<Phase, string> = {
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking",
  ended: "Call ended",
};
const MOODS: Record<Phase, Mood> = {
  connecting: "asleep",
  listening: "idle",
  thinking: "thinking",
  speaking: "writing",
  ended: "asleep",
};

export const useCallState = (call: CallClient) => useSyncExternalStore(call.subscribe, call.state);

export function CallStage({
  call,
  partner,
  onMinimize,
  onClose,
}: {
  call: CallClient;
  /** Known before the server answers, so the character is there from the start. */
  partner?: { id: string; name: string; avatar: string };
  onMinimize?: () => void;
  onClose?: () => void;
}) {
  const state = useCallState(call);
  const [captions, setCaptions] = useState(true);
  const [history, setHistory] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => leaveStage(stage.current), []);
  const { phase, muted, level, lines, notice, approval } = state;
  const bot = state.bot ?? partner;
  const look = bot ? readLook(bot.avatar, bot.id) : undefined;
  const last = lines.at(-1);
  const talking = !muted && phase === "listening" && level > 0.25;
  const status = muted && phase === "listening" ? "Muted" : STATUS[phase];
  const spoken = useMemo(
    () =>
      lines.map((line) => ({
        key: line.id,
        name: line.who === "you" ? "You" : (bot?.name ?? ""),
        look: line.who === "bot" ? look : undefined,
        at: line.at,
        text: line.text,
      })),
    [lines, bot, look],
  );
  useEffect(() => stage.current?.focus(), []);
  const leave = () => {
    call.hangUp();
    onClose?.();
  };
  return (
    <div
      ref={stage}
      role="dialog"
      aria-modal="true"
      aria-label={`Call with ${bot?.name ?? "your bot"}`}
      tabIndex={-1}
      className={STAGE}
      onKeyDown={(event) => {
        if (event.key === "Escape") (phase === "ended" ? leave : onMinimize)?.();
      }}
    >
      <header className={STAGE_HEADER}>
        <WindowButtons />
        <h1 className={STAGE_TITLE}>{bot?.name ?? "RightThere"}</h1>
        {state.startedAt && phase !== "ended" ? (
          <span className="flex shrink-0 items-center gap-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
            <Elapsed from={state.startedAt} />
          </span>
        ) : null}
        {onMinimize ? (
          <Button variant="ghost" className="ms-auto" onClick={onMinimize}>
            <Minimize2 />
            <span className="max-sm:sr-only">Minimize</span>
          </Button>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row">
        <ul
          aria-label="In this call"
          className="grid min-h-0 min-w-0 flex-1 gap-3 max-sm:grid-rows-2 sm:grid-cols-2"
        >
          <Tile
            color={look?.color ?? "var(--ink)"}
            name={bot?.name}
            active={phase === "speaking"}
            status={
              phase === "speaking" ? (
                <>
                  <AudioLines aria-hidden="true" className="size-4 text-success" /> Speaking
                </>
              ) : phase === "thinking" ? (
                "Thinking…"
              ) : null
            }
          >
            {look ? (
              <BotAvatar
                look={look}
                size={168}
                mood={MOODS[phase]}
                className="max-sm:scale-75 motion-safe:transition-transform"
              />
            ) : null}
          </Tile>
          <Tile
            color="var(--ink)"
            active={talking}
            name={
              <>
                {muted ? <MicOff aria-hidden="true" className="size-3.5 text-danger" /> : null}
                You
              </>
            }
            status={muted ? "Muted" : talking ? <LevelMeter level={level} /> : null}
          >
            <span className="grid size-28 place-items-center rounded-full bg-ink/[0.09] text-ink max-sm:size-20">
              <UserRound aria-hidden="true" className="size-10" />
            </span>
          </Tile>
        </ul>
        {history ? (
          <aside className={STAGE_ASIDE}>
            <Transcript
              lines={spoken}
              empty="What you both say appears here."
              onClose={() => setHistory(false)}
            />
          </aside>
        ) : null}
      </div>
      <div className="flex h-16 shrink-0 items-center justify-center gap-3 px-2 max-[520px]:h-14">
        {notice ? (
          <p role="alert" className="max-h-full max-w-[64ch] text-center text-body-sm text-warning">
            {notice}
          </p>
        ) : approval ? (
          <>
            <span className="text-body-sm">{bot?.name} needs your OK for something.</span>
            {onMinimize ? (
              <Button variant="secondary" size="sm" onClick={onMinimize}>
                Open the chat
              </Button>
            ) : null}
          </>
        ) : captions && last ? (
          <p
            role="status"
            className="thin-scroll max-h-12 max-w-[68ch] overflow-y-auto text-center text-body-lg leading-6 text-pretty wrap-anywhere sm:text-heading3"
          >
            <bdi className="me-2 text-body-sm font-semibold text-ink-secondary">
              {last.who === "you" ? "You" : bot?.name}
            </bdi>
            <bdi>{last.text.slice(-220)}</bdi>
          </p>
        ) : phase === "listening" ? (
          <span className="text-body text-ink-secondary">Say something. {bot?.name} listens.</span>
        ) : null}
      </div>
      <footer className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 pb-4 sm:pb-5">
        {phase === "speaking" ? (
          <Button
            variant="outline"
            size="lg"
            className={cn(STAGE_CONTROL, "justify-self-start")}
            aria-label="Interrupt"
            onClick={() => call.interrupt()}
          >
            <Square />
            <span className="hidden min-[820px]:inline">Interrupt</span>
          </Button>
        ) : (
          <div
            role="status"
            className="flex min-w-0 items-center gap-2.5 text-body-sm text-ink-secondary"
          >
            {muted ? (
              <MicOff aria-hidden="true" className="size-4" />
            ) : phase === "thinking" || phase === "connecting" ? (
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
            ) : phase === "listening" ? (
              <LevelMeter level={level} />
            ) : null}
            <span className="truncate max-[820px]:sr-only">{status}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          {phase === "ended" ? (
            onClose ? (
              <Button size="lg" className={STAGE_CONTROL} onClick={leave}>
                Close
              </Button>
            ) : null
          ) : (
            <>
              <Button
                variant="outline"
                size="lg"
                className={cn(STAGE_CONTROL, muted && PRESSED)}
                aria-pressed={muted}
                aria-label="Mute"
                onClick={() => call.mute(!muted)}
              >
                {muted ? <MicOff /> : <Mic />}
                <span className="max-sm:hidden">{muted ? "Unmute" : "Mute"}</span>
              </Button>
              <Button
                variant="outline"
                size="lg"
                className={cn(STAGE_CONTROL, captions && PRESSED)}
                aria-pressed={captions}
                aria-label="Captions"
                onClick={() => setCaptions(!captions)}
              >
                <Captions />
                <span className="max-sm:hidden">Captions</span>
              </Button>
              <Button
                variant="destructive"
                size="lg"
                className={STAGE_CONTROL}
                aria-label="Hang up"
                onClick={leave}
              >
                <PhoneOff />
                <span className="max-sm:hidden">Hang up</span>
              </Button>
            </>
          )}
        </div>
        <Button
          variant={history ? "outline" : "ghost"}
          size="lg"
          className={cn(STAGE_CONTROL, "justify-self-end", history && PRESSED)}
          aria-expanded={history}
          aria-label="Transcript"
          onClick={() => setHistory(!history)}
        >
          <ScrollText />
          <span className="hidden min-[820px]:inline">Transcript</span>
        </Button>
      </footer>
    </div>
  );
}

/** The call while the owner looks at something else. */
export function LiveCallBar({
  call,
  onOpen,
  onClose,
}: {
  call: CallClient;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { bot, phase, muted, startedAt, notice, approval } = useCallState(call);
  const hint = notice || (approval ? "Needs your OK in the chat" : "");
  return (
    <LiveBar
      title={bot?.name ?? "Call"}
      startedAt={phase === "ended" ? 0 : startedAt}
      status={phase === "ended" ? "Call ended" : muted ? "Muted" : STATUS[phase]}
      hint={hint}
    >
      {phase === "ended" ? (
        <Button size="sm" variant="secondary" onClick={onClose}>
          Close
        </Button>
      ) : (
        <>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={muted ? "Unmute" : "Mute"}
            onClick={() => call.mute(!muted)}
          >
            {muted ? <MicOff /> : <Mic />}
          </Button>
          <Button size="sm" variant="secondary" onClick={onOpen}>
            Open
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              call.hangUp();
              onClose();
            }}
          >
            <PhoneOff /> Hang up
          </Button>
        </>
      )}
    </LiveBar>
  );
}

export function LiveBar({
  title,
  status,
  startedAt,
  hint,
  children,
}: {
  title: string;
  status: string;
  startedAt: number;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex w-full animate-rise flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-success/40 bg-panel px-3 py-2 text-body-sm shadow-lg"
    >
      <span
        aria-hidden="true"
        className="size-2 shrink-0 animate-pulse rounded-full bg-success motion-reduce:animate-none"
      />
      <span className="min-w-0 truncate font-medium">{title}</span>
      {startedAt ? <Elapsed from={startedAt} /> : null}
      <span className="truncate text-ink-secondary">{status}</span>
      <span className="ms-auto flex shrink-0 items-center gap-1">{children}</span>
      {hint ? (
        <span role="status" className="w-full min-w-0 text-label text-warning">
          {hint}
        </span>
      ) : null}
    </section>
  );
}

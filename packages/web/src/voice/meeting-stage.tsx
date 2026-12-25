// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { AudioLines, LogOut, Minimize2, UsersRound } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, useSave } from "../lib/api.ts";
import { leave as leaveStage } from "../lib/leave.ts";
import { MEETING_STATUS, type Meeting } from "../settings/meetings.tsx";
import { WindowButtons } from "../shell/window-buttons.tsx";
import { Button } from "../ui/button.tsx";
import { LiveBar } from "./call-stage.tsx";
import {
  Elapsed,
  STAGE,
  STAGE_ASIDE,
  STAGE_CONTROL,
  STAGE_HEADER,
  STAGE_TITLE,
  Tile,
  Transcript,
} from "./stage.tsx";

/** What a bot hears in a meeting, while it is there. */
export function MeetingStage({
  meeting,
  bot,
  bots,
  onMinimize,
}: {
  meeting: Meeting;
  bot: Bot | undefined;
  /** To show the other bots of this meeting with their own faces in the transcript. */
  bots: Bot[];
  onMinimize: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => leaveStage(stage.current), []);
  const leave = useSave(() => api.meetings.leave({ id: meeting.id }), onMinimize);
  const look = bot ? readLook(bot.avatar, bot.id) : undefined;
  const live = meeting.status === "live";
  const last = meeting.transcript.at(-1);
  const lines = useMemo(
    () =>
      meeting.transcript.map((line, index) => {
        const said = bots.find(({ name }) => name === line.from);
        return {
          key: index,
          name: line.from,
          look: said ? readLook(said.avatar, said.id) : undefined,
          at: line.at,
          text: line.text,
        };
      }),
    [meeting.transcript, bots],
  );
  useEffect(() => stage.current?.focus(), []);
  return (
    <div
      ref={stage}
      role="dialog"
      aria-modal="true"
      aria-label={meeting.title}
      tabIndex={-1}
      className={STAGE}
      onKeyDown={(event) => {
        if (event.key === "Escape") onMinimize();
      }}
    >
      <header className={STAGE_HEADER}>
        <WindowButtons />
        <h1 className={STAGE_TITLE}>{meeting.title}</h1>
        {live ? (
          <span className="flex shrink-0 items-center gap-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
            <Elapsed from={meeting.startsAt} />
          </span>
        ) : null}
        <Button variant="ghost" className="ms-auto" onClick={onMinimize}>
          <Minimize2 />
          <span className="max-sm:sr-only">Minimize</span>
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row">
        <ul
          aria-label="In this meeting"
          className="grid min-h-0 min-w-0 flex-1 gap-3 max-sm:grid-rows-2 lg:grid-cols-2"
        >
          <Tile
            color={look?.color ?? "var(--ink)"}
            name={bot?.name ?? "Bot"}
            active={live}
            status={
              live ? (
                <>
                  <AudioLines aria-hidden="true" className="size-4 text-success" /> Taking notes
                </>
              ) : (
                MEETING_STATUS[meeting.status]
              )
            }
          >
            {look ? (
              <BotAvatar look={look} size={168} mood={live ? "writing" : "thinking"} />
            ) : null}
          </Tile>
          <Tile
            color="var(--ink)"
            name={meeting.url ? "Everybody else" : "You and the others"}
            active={false}
          >
            <span className="grid size-28 place-items-center rounded-full bg-ink/[0.09] max-sm:size-20">
              <UsersRound aria-hidden="true" className="size-10" />
            </span>
          </Tile>
        </ul>
        <aside className={STAGE_ASIDE}>
          <Transcript
            lines={lines}
            empty={
              live
                ? "Nobody has said anything yet."
                : meeting.url
                  ? "It starts when the bot is let in."
                  : "It starts when the sound arrives."
            }
          />
        </aside>
      </div>
      <div className="flex h-16 shrink-0 items-center justify-center px-2 text-center">
        {meeting.problem ? (
          <p role="alert" className="max-w-[64ch] text-body-sm text-warning">
            {meeting.problem}
          </p>
        ) : live && !last ? (
          <p className="text-body text-ink-secondary">
            Everybody should know that {bot?.name ?? "a bot"} is writing along.
          </p>
        ) : last ? (
          <p className="line-clamp-2 max-w-[68ch] text-body-lg leading-6 sm:text-heading3">
            {last.text}
          </p>
        ) : (
          <p className="text-body text-ink-secondary">
            {meeting.url
              ? `Somebody in the meeting has to let “${bot?.name} - AI notes” in.`
              : "Connecting to the sound of this computer…"}
          </p>
        )}
      </div>
      <footer className="flex shrink-0 justify-center pb-4 sm:pb-5">
        <Button
          variant="destructive"
          size="lg"
          className={STAGE_CONTROL}
          disabled={leave.isPending}
          onClick={() => leave.mutate(undefined)}
        >
          <LogOut /> {meeting.url ? `Take ${bot?.name ?? "the bot"} out` : "Stop listening"}
        </Button>
      </footer>
    </div>
  );
}

export function LiveMeetingBar({
  meeting,
  bot,
  onOpen,
}: {
  meeting: Meeting;
  bot: Bot | undefined;
  onOpen: () => void;
}) {
  const leave = useSave(() => api.meetings.leave({ id: meeting.id }));
  return (
    <LiveBar
      title={bot ? `${bot.name} · ${meeting.title}` : meeting.title}
      startedAt={meeting.status === "live" ? meeting.startsAt : 0}
      status={MEETING_STATUS[meeting.status]}
      hint={meeting.problem || "Everybody there should know that a bot is writing along."}
    >
      <Button size="sm" variant="secondary" onClick={onOpen}>
        Open
      </Button>
      <Button
        size="sm"
        variant="destructive"
        disabled={leave.isPending}
        onClick={() => leave.mutate(undefined)}
      >
        Leave
      </Button>
    </LiveBar>
  );
}

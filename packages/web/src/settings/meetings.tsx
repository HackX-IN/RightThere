import { Ear, NotebookPen, Video } from "lucide-react";
import { useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import {
  api,
  type Bot,
  errorText,
  isLive,
  type Meeting,
  useBots,
  useMeetings,
  useSave,
  useVoice,
} from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { TranscriptLine } from "../voice/stage.tsx";
import { useBotAccount } from "./bot-account.ts";
import { SettingsCard, SettingsGroup, SettingsListRow, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

export type { Meeting } from "../lib/api.ts";

export const MEETING_STATUS: Record<Meeting["status"], string> = {
  planned: "Planned",
  joining: "Joining…",
  waiting: "Waiting to be let in",
  live: "Taking notes",
  ended: "Ended",
  failed: "Did not work",
  missed: "Missed",
};

export function MeetingSettings({
  onVoice,
  onOpen,
  onStage,
}: {
  onVoice: () => void;
  onOpen: (threadId: string) => void;
  onStage: (id: string) => void;
}) {
  const meetings = useMeetings();
  const voice = useVoice();
  const bots = useBots();
  const [shownId, setShownId] = useState<string | null>(null);
  const shown = meetings.data?.find(({ id }) => id === shownId);
  const deaf = voice.data?.hearing.ready === false;
  const groups = [
    {
      title: "Next",
      list: [
        ...(meetings.data?.filter(isLive) ?? []),
        ...(meetings.data?.filter(({ status }) => status === "planned") ?? []),
      ],
    },
    { title: "Before", list: meetings.data?.filter((m) => m.status !== "planned" && !isLive(m)) },
  ];
  return (
    <>
      {deaf ? (
        <SettingsGroup>
          <SettingsRow
            icon={<Ear />}
            label="Your bots cannot hear yet"
            description="Download the speech model once. It runs on this computer."
            control={
              <Button variant="secondary" size="sm" onClick={onVoice}>
                Set up
              </Button>
            }
          />
        </SettingsGroup>
      ) : null}
      <BotAccount />
      {meetings.data?.length === 0 || meetings.isError ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "cat", color: "#8f6bff" }}
            icon={Video}
            title={meetings.isError ? "Could not load your meetings" : "No meetings yet"}
          >
            Paste a meeting link in a bot's chat and ask it to join. Tell it what to say for you,
            and it attends in your place.
          </EmptyState>
        </SettingsCard>
      ) : (
        groups.map(({ title, list }, index) =>
          list?.length || index === 0 ? (
            <SettingsGroup key={title} title={title}>
              {list?.map((meeting) => {
                const bot = bots.data?.find(({ id }) => id === meeting.botId);
                return (
                  <SettingsListRow
                    key={meeting.id}
                    leading={
                      bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} /> : undefined
                    }
                    label={meeting.title}
                    onClick={() => (isLive(meeting) ? onStage(meeting.id) : setShownId(meeting.id))}
                  >
                    <span className="shrink-0 text-body-sm text-ink-secondary">
                      {meeting.status === "planned" || meeting.status === "ended"
                        ? new Date(meeting.startsAt).toLocaleString([], {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : MEETING_STATUS[meeting.status]}
                    </span>
                  </SettingsListRow>
                );
              })}
              {list?.length ? null : (
                <SettingsRow label={<span className="text-ink-secondary">Nothing planned</span>} />
              )}
            </SettingsGroup>
          ) : null,
        )
      )}
      <p className="px-4 text-body-sm text-ink-secondary">
        Tell everybody that a bot is writing along, and send it out when somebody does not want
        that. In many places the law asks for their consent.
      </p>
      {shown ? (
        <MeetingPage
          meeting={shown}
          bot={bots.data?.find(({ id }) => id === shown.botId)}
          onOpen={onOpen}
          onBack={() => setShownId(null)}
        />
      ) : null}
    </>
  );
}

/** One mail account is all that the bots need. Other apps are connected when a bot first goes there. */
function BotAccount() {
  const account = useBotAccount();
  const [removing, setRemoving] = useState(false);
  const signIn = useSave((site: "meet" | "clickup") => api.meetings.signIn({ site }));
  const remove = useSave(
    () => api.meetings.removeAccount(),
    () => setRemoving(false),
  );
  if (!account) return null;
  const { added, signingIn } = account;
  const waiting = signingIn || signIn.isPending;
  return (
    <SettingsGroup title="Your bot's account">
      <ConfirmInline
        asking={removing}
        question="Remove this account?"
        description="It is signed out of every app on this computer. The account itself stays."
        confirmLabel="Remove"
        className="px-4 py-3"
        busy={remove.isPending}
        failed={remove.isError}
        onCancel={() => setRemoving(false)}
        onConfirm={() => remove.mutate(undefined)}
      >
        <SettingsRow
          leading={<AppLogo id="gmail" />}
          label={added ? account.name || "Google account" : "Give your bots one Google account"}
          description={
            signingIn
              ? "Sign in in the Chrome window, then close that window."
              : added
                ? "That is all. Paste a meeting link in a chat and ask a bot to join."
                : "A spare one, named like “Sam's AI assistant”. You sign in once, in Chrome, and never again for each app. RightThere never sees the password."
          }
          control={
            added && !signingIn ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Remove the account"
                tip={false}
                onClick={() => setRemoving(true)}
              >
                Remove
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={waiting}
                onClick={() => signIn.mutate("meet")}
              >
                {waiting ? "Waiting…" : "Add account"}
              </Button>
            )
          }
        />
      </ConfirmInline>
      {account.stuck.includes("clickup") ? (
        <SettingsRow
          leading={<AppLogo id="clickup" />}
          label="ClickUp wants you once"
          description="It did not let your bot in with Google by itself. Sign in there one time."
          control={
            <Button
              type="button"
              size="sm"
              aria-label="Sign in to ClickUp"
              tip={false}
              disabled={waiting}
              onClick={() => signIn.mutate("clickup")}
            >
              {waiting ? "Waiting…" : "Sign in"}
            </Button>
          }
        />
      ) : null}
      {signIn.isError ? (
        <p role="alert" className="px-4 py-3 text-body-sm text-danger">
          {errorText(signIn.error, "It did not open. Try again.")}
        </p>
      ) : null}
      <SettingsRow
        leading={<Marks ids={["meet", "clickup"]} />}
        label="Joins for you"
        description="Google Meet and ClickUp SyncUps. Your bot signs in there by itself."
      />
      <SettingsRow
        leading={<Marks ids={["slack", "zoom"]} />}
        label="Listens next to you"
        description="Zoom, Teams, Slack huddles and any other app. They do not let bots in, so you join, press + and choose “Listen to a meeting”. No account needed."
      />
    </SettingsGroup>
  );
}

function Marks({ ids }: { ids: string[] }) {
  return (
    <span aria-hidden="true" className="flex -space-x-2">
      {ids.map((id) => (
        <AppLogo key={id} id={id} className="size-8 bg-menu ring-[0.5px] ring-ink/15" />
      ))}
    </span>
  );
}

function MeetingPage({
  meeting,
  bot,
  onOpen,
  onBack,
}: {
  meeting: Meeting;
  bot: Bot | undefined;
  onOpen: (threadId: string) => void;
  onBack: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const remove = useSave(() => api.meetings.remove({ id: meeting.id }), onBack);
  const { threadId } = meeting;
  const planned = meeting.status === "planned";
  return (
    <Subpage
      title={meeting.title}
      description={`${MEETING_STATUS[meeting.status]} · ${new Date(meeting.startsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`}
      leading={bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={36} /> : undefined}
      busy={remove.isPending}
      onBack={onBack}
    >
      <SettingsGroup>
        {meeting.problem ? <SettingsRow label={meeting.problem} /> : null}
        <SettingsRow
          label={meeting.url ? "Link" : "Heard on this computer"}
          description={meeting.url || "You were in the meeting yourself."}
        />
        {threadId ? (
          <SettingsRow
            icon={<NotebookPen />}
            label="Notes and action items"
            control={
              <Button size="sm" onClick={() => onOpen(threadId)}>
                Open
              </Button>
            }
          />
        ) : null}
      </SettingsGroup>
      {meeting.transcript.length > 0 ? (
        <section>
          <h3 className="mb-2.5 px-4 text-body-sm font-medium">Transcript</h3>
          <SettingsCard className="max-h-[420px] space-y-4 overflow-y-auto">
            {meeting.transcript.map((line, index) => (
              <TranscriptLine
                // biome-ignore lint/suspicious/noArrayIndexKey: two lines can have the same time.
                key={`${line.at}-${index}`}
                line={{ key: index, name: line.from, at: line.at, text: line.text }}
              />
            ))}
          </SettingsCard>
        </section>
      ) : null}
      <ConfirmInline
        asking={asking}
        question="Delete the transcript?"
        description="It is deleted for good, for every bot that was there. Notes in the chat stay."
        confirmLabel="Delete"
        className="px-4"
        busy={remove.isPending}
        failed={remove.isError}
        onCancel={() => setAsking(false)}
        onConfirm={() => remove.mutate(undefined)}
      >
        <Button
          variant="destructive-secondary"
          className="mx-4"
          disabled={remove.isPending}
          onClick={() => (planned ? remove.mutate(undefined) : setAsking(true))}
        >
          {planned ? "Cancel this meeting" : "Delete the transcript"}
        </Button>
      </ConfirmInline>
      {planned && remove.isError ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          Could not cancel it.
        </p>
      ) : null}
    </Subpage>
  );
}

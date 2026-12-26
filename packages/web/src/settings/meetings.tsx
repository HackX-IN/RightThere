import { APPS, type CatalogApp } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { NotebookPen, Video } from "lucide-react";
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
import { FormLink } from "../ui/form.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { TranscriptLine } from "../voice/stage.tsx";
import { useConnect, waitingText } from "./connect.ts";
import {
  SettingsCard,
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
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
      <BotAccounts />
      <FromCalendar
        bots={bots.data ?? []}
        planned={meetings.data?.filter(({ status }) => status === "planned") ?? []}
        deaf={deaf}
      />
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

const CALENDAR = APPS.find(({ id }) => id === "calendar") as CatalogApp;

/** The owner's next meetings. One switch sends a bot, so that no link has to be copied. */
type Site = "meet" | "clickup";
const siteOf = (url: string): Site =>
  url.startsWith("https://app.clickup.com/") ? "clickup" : "meet";

const ACCOUNTS: Record<Site, { label: string; meeting: string; needed: string; how: string }> = {
  meet: {
    label: "Google, for Meet",
    meeting: "Google Meet",
    needed:
      "Meet turns away a bot without an account. Use a spare Google account, named like “Sam's AI assistant”.",
    how: "Sign in to Google in the Chrome window, then close that window.",
  },
  clickup: {
    label: "ClickUp, for SyncUps",
    meeting: "ClickUp SyncUp",
    needed:
      "Invite the bot's account to the channel, and name its profile as an AI assistant. “Continue with Google” uses the account above.",
    how: "Sign in to ClickUp in the Chrome window, then close that window.",
  },
};

function FromCalendar({ bots, planned, deaf }: { bots: Bot[]; planned: Meeting[]; deaf: boolean }) {
  const accounts = useAccounts();
  const { source, state, tooLittle, url, problem, start, cancel } = useConnect(CALENDAR);
  const [chosen, setChosen] = useState("");
  const upcoming = useQuery({
    queryKey: ["upcoming", source?.id],
    queryFn: ({ signal }) => api.meetings.upcoming(undefined, { signal }),
    enabled: source !== undefined,
    staleTime: 60_000,
  });
  const bot = bots.find(({ id }) => id === chosen) ?? bots[0];
  const send = useSave((next: { title: string; url: string; startsAt: number }) =>
    api.meetings.add({ ...next, botId: bot?.id ?? "", speaks: false }),
  );
  const call = useSave((ids: string[]) =>
    Promise.all(ids.map((id) => api.meetings.remove({ id }))),
  );
  const waiting = state === "waiting";
  if (!source || waiting) {
    return (
      <SettingsGroup title="From your calendar">
        <SettingsRow
          leading={<AppLogo id="calendar" />}
          label="Google Calendar"
          description={
            waiting
              ? waitingText(CALENDAR, tooLittle)
              : state === "unavailable"
                ? "One click needs Claude Code, signed in on this computer. Connectors has the longer way."
                : (problem ?? "Connect it once. Your next Meet meetings appear here.")
          }
          control={
            waiting ? (
              <span className="flex items-center gap-2">
                {url ? <FormLink href={url}>Open the page again</FormLink> : null}
                <Button variant="secondary" size="sm" onClick={cancel}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button size="sm" disabled={state === "busy"} onClick={() => void start()}>
                {state === "busy" ? "Connecting…" : "Connect"}
              </Button>
            )
          }
        />
      </SettingsGroup>
    );
  }
  const answer = upcoming.data;
  const list = answer?.state === "ok" ? answer.meetings : [];
  const trouble =
    (send.error && errorText(send.error, "Could not plan it.")) ||
    (call.error && errorText(call.error, "Could not call it off.")) ||
    (answer?.state === "problem" && answer.problem) ||
    (upcoming.isError && "Could not read your calendar.");
  return (
    <SettingsGroup
      title="From your calendar"
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={upcoming.isFetching}
          onClick={() => void upcoming.refetch()}
        >
          {upcoming.isFetching ? "Looking…" : "Look again"}
        </Button>
      }
    >
      {bots.length > 1 && list.length > 0 ? (
        <SettingsRow
          label="Who joins"
          control={
            <OptionSelect
              aria-label="Who joins"
              size="sm"
              className="w-36"
              value={bot?.id ?? ""}
              options={bots.map(({ id, name }) => ({ value: id, label: name }))}
              onValueChange={setChosen}
            />
          }
        />
      ) : null}
      {list.map((event) => {
        const at = new Date(event.startsAt).toLocaleString([], {
          weekday: "long",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        });
        // Without its own account a bot cannot come into Meet, so there is nothing to switch on.
        if (!accounts?.[siteOf(event.url)].signedIn) {
          return (
            <SettingsRow
              key={event.id}
              label={event.title}
              description={`${at} · ${ACCOUNTS[siteOf(event.url)].meeting}. Sign in the account for it above to send it.`}
              control={<FormLink href={event.url}>Open</FormLink>}
            />
          );
        }
        const plans = planned.filter(
          (meeting) => meeting.url === event.url && meeting.startsAt === event.startsAt,
        );
        return (
          <SettingsSwitchRow
            key={event.id}
            label={event.title}
            description={`${at} · ${ACCOUNTS[siteOf(event.url)].meeting}`}
            checked={plans.length > 0}
            disabled={deaf || !bot || send.isPending || call.isPending}
            onCheckedChange={(on) =>
              on
                ? send.mutate({ title: event.title, url: event.url, startsAt: event.startsAt })
                : call.mutate(plans.map(({ id }) => id))
            }
          />
        );
      })}
      {trouble ? (
        <SettingsRow
          label={
            <span role="alert" className="text-danger">
              {trouble}
            </span>
          }
        />
      ) : null}
      {!trouble && list.length === 0 ? (
        <SettingsRow
          label={
            <span className="text-ink-secondary">
              {upcoming.isPending
                ? "Reading your calendar…"
                : "No Meet meeting in the next seven days"}
            </span>
          }
        />
      ) : null}
    </SettingsGroup>
  );
}

function useAccounts() {
  return useQuery({
    queryKey: ["meeting-accounts"],
    queryFn: () => api.meetings.accounts(),
    // The owner is in another window while they sign in.
    refetchInterval: (query) =>
      Object.values(query.state.data ?? {}).some((account) => account.signingIn) ? 2000 : false,
  }).data;
}

/** The accounts that the bot comes into meetings with, one for each kind. */
function BotAccounts() {
  return (
    <SettingsGroup title="Your bot's sign-ins">
      <BotAccount site="meet" />
      <BotAccount site="clickup" />
    </SettingsGroup>
  );
}

function BotAccount({ site }: { site: Site }) {
  const account = useAccounts()?.[site];
  const signIn = useSave(() => api.meetings.signIn({ site }));
  const signOut = useSave(() => api.meetings.signOut({ site }));
  const { label, needed, how } = ACCOUNTS[site];
  return (
    <SettingsRow
      label={label}
      description={account?.signedIn ? "Signed in." : account?.signingIn ? how : needed}
      control={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={`${account?.signedIn ? "Sign out of" : "Sign in to"} the ${label}`}
          tip={false}
          disabled={account?.signingIn || signIn.isPending || signOut.isPending}
          onClick={() => (account?.signedIn ? signOut : signIn).mutate(undefined)}
        >
          {account?.signedIn ? "Sign out" : account?.signingIn ? "Waiting…" : "Sign in"}
        </Button>
      }
    />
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

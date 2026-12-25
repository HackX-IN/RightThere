import { APPS, type CatalogApp } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { Headphones, NotebookPen, Plus, UserRoundPlus, Video } from "lucide-react";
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
import { Form, FormChoice, FormField, FormLink, FormPart, FormSelect } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { ListenError, startListening } from "../voice/listen-client.ts";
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
  const [planning, setPlanning] = useState(false);
  const [shownId, setShownId] = useState<string | null>(null);
  const shown = meetings.data?.find(({ id }) => id === shownId);
  const deaf = voice.data?.hearing.ready === false;
  const plan = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!bots.data?.length || deaf}
      onClick={() => setPlanning(true)}
    >
      <Plus aria-hidden="true" /> Send a bot
    </Button>
  );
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
            action={plan}
          >
            A bot joins as a guest, says that it is an AI, listens, and writes the notes and action
            items for you.
          </EmptyState>
        </SettingsCard>
      ) : (
        groups.map(({ title, list }, index) =>
          list?.length || index === 0 ? (
            <SettingsGroup key={title} title={title} action={index === 0 ? plan : undefined}>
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
      {planning ? (
        <PlanPage
          bots={bots.data ?? []}
          onVoice={onVoice}
          onStage={onStage}
          onBack={() => setPlanning(false)}
        />
      ) : null}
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
function FromCalendar({ bots, planned, deaf }: { bots: Bot[]; planned: Meeting[]; deaf: boolean }) {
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
                : (problem ??
                  "Connect it once. Your next Meet and Teams meetings appear here, each with a switch to send a bot.")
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
        const plans = planned.filter(
          (meeting) => meeting.url === event.url && meeting.startsAt === event.startsAt,
        );
        return (
          <SettingsSwitchRow
            key={event.id}
            label={event.title}
            description={`${new Date(event.startsAt).toLocaleString([], { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${event.url.includes("meet.google") ? "Google Meet" : "Teams"}`}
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
                : "No Meet or Teams meeting in the next seven days"}
            </span>
          }
        />
      ) : null}
    </SettingsGroup>
  );
}

/** The server holds to the same number. */
const MAX_GUESTS = 3;

const twoDigits = (value: number) => String(value).padStart(2, "0");

const listenProblem = (error: unknown) =>
  error instanceof ListenError ? error.message : errorText(error, "It did not start. Try again.");

const ZOOM = /^https:\/\/([\w-]+\.)*zoom\.(us|com)\//;
const JOINABLE =
  /^https:\/\/(meet\.google\.com\/[a-z-]{12}|teams\.(microsoft\.com|live\.com|cloud\.microsoft)\/(meet|l\/meetup-join)\/)/;

function PlanPage({
  bots,
  onVoice,
  onStage,
  onBack,
}: {
  bots: Bot[];
  onVoice: () => void;
  onStage: (id: string) => void;
  onBack: () => void;
}) {
  // The next full hour, which late in the evening is tomorrow.
  const next = new Date(Date.now() + 3_600_000);
  const [how, setHow] = useState<"guest" | "listen">("guest");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState(bots[0] ? [bots[0].id] : []);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState(next.toLocaleDateString("en-CA"));
  const [time, setTime] = useState(`${twoDigits(next.getHours())}:00`);
  const [speaks, setSpeaks] = useState(false);
  const [botId = "", ...alsoBotIds] = chosen;
  const bot = bots.find(({ id }) => id === botId);
  // Only a guest can bring company: listening on this computer is one bot.
  const going = how === "guest" ? chosen : chosen.slice(0, 1);
  const local = useVoice().data?.speaking.ready;
  const mute = bots.some(
    ({ id, voice }) => going.includes(id) && voice.kind === "system" && !local,
  );
  const later = new Date(`${date}T${time}`).getTime();
  const save = useSave(
    () =>
      api.meetings.add({
        url,
        title,
        botId,
        alsoBotIds,
        speaks: speaks && !mute,
        startsAt: when === "now" ? Date.now() : later,
      }),
    onBack,
  );
  const listen = useSave(
    () => startListening({ botId, title: title.trim() || "Meeting" }),
    (id) => {
      onBack();
      onStage(id);
    },
  );
  const listens = how === "listen";
  const zoom = ZOOM.test(url);
  const busy = save.isPending || listen.isPending;
  const problem = listens
    ? listen.error && listenProblem(listen.error)
    : save.error && errorText(save.error, "Could not plan it. Check the link.");
  return (
    <Subpage
      title="Send a bot to a meeting"
      description="It listens, then writes the notes and action items for you."
      leading={<AppLogo id={listens ? undefined : "meet"} fallback={Video} />}
      busy={busy}
      onBack={onBack}
    >
      <Form
        save={listens ? listen : save}
        submit={listens ? "Start listening" : when === "now" ? "Join now" : "Plan it"}
        problem={problem}
        onSubmit={() => (listens ? listen : save).mutate(undefined)}
        onCancel={onBack}
      >
        <FormPart>
          <FormField label="How">
            <FormChoice
              value={how}
              options={[
                {
                  value: "guest",
                  label: "The bot joins as a guest",
                  about: "Google Meet and Microsoft Teams, when the meeting allows guests.",
                  icon: <UserRoundPlus />,
                },
                {
                  value: "listen",
                  label: "I join, the bot listens",
                  about: "Any app on this computer. The bot hears what you hear.",
                  icon: <Headphones />,
                },
              ]}
              onValueChange={setHow}
            />
          </FormField>
          {listens ? null : (
            <FormField
              label="Meeting link"
              help={
                zoom ? (
                  <>
                    Zoom turns automated guests away.{" "}
                    <button
                      type="button"
                      className="text-link underline"
                      onClick={() => setHow("listen")}
                    >
                      Let the bot listen on this computer
                    </button>
                  </>
                ) : undefined
              }
              missing={!url && "Paste the link from the invitation."}
              problem={!zoom && !JOINABLE.test(url) && "This is not a Google Meet or Teams link."}
            >
              {(control) => (
                <Input
                  {...control}
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  value={url}
                  onChange={(event) => setUrl(event.target.value.trim())}
                />
              )}
            </FormField>
          )}
          <FormField
            label="Name"
            optional={listens}
            missing={!listens && !title.trim() && "Give the meeting a name for your notes."}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={120}
                placeholder="Weekly planning"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </FormField>
          {listens || bots.length < 2 ? (
            <FormField label="Who goes" missing={!bot && "Choose a bot."}>
              {(control) => (
                <FormSelect
                  {...control}
                  value={botId}
                  options={bots.map(({ id, name }) => ({ value: id, label: name }))}
                  onValueChange={(id) => setChosen([id])}
                />
              )}
            </FormField>
          ) : null}
        </FormPart>
        {listens || bots.length < 2 ? null : (
          <SettingsGroup title="Who goes, up to three">
            {bots.map(({ id, name }) => (
              <SettingsSwitchRow
                key={id}
                label={name}
                checked={chosen.includes(id)}
                disabled={chosen.includes(id) ? chosen.length === 1 : chosen.length >= MAX_GUESTS}
                onCheckedChange={(on) =>
                  setChosen(on ? [...chosen, id] : chosen.filter((one) => one !== id))
                }
              />
            ))}
          </SettingsGroup>
        )}
        {listens ? (
          <FormPart>
            <p className="text-body-sm text-ink-secondary">
              Tell everybody first that a bot is writing along. It hears your microphone and every
              sound of this computer until you stop it, so close what should not be in the notes.
            </p>
          </FormPart>
        ) : (
          <FormPart>
            <FormField label="When">
              <FormChoice
                value={when}
                options={[
                  { value: "now", label: "Now" },
                  { value: "later", label: "Later" },
                ]}
                onValueChange={setWhen}
              />
            </FormField>
            {when === "later" ? (
              <div className="grid grid-cols-[3fr_2fr] gap-3 sm:grid-cols-2">
                <FormField label="Date" missing={!date && "Choose a day."}>
                  {(control) => (
                    <Input
                      {...control}
                      type="date"
                      value={date}
                      onChange={(event) => setDate(event.target.value)}
                    />
                  )}
                </FormField>
                <FormField label="Time" missing={!time && "Choose a time."}>
                  {(control) => (
                    <Input
                      {...control}
                      type="time"
                      value={time}
                      onChange={(event) => setTime(event.target.value)}
                    />
                  )}
                </FormField>
              </div>
            ) : null}
          </FormPart>
        )}
        {listens ? null : (
          <SettingsSwitchRow
            label="Answer when somebody says its name"
            description={
              mute ? (
                <>
                  Needs a voice.{" "}
                  <button type="button" className="text-link underline" onClick={onVoice}>
                    Choose one
                  </button>
                </>
              ) : (
                "It speaks only about what was said there. It cannot use your tools, memory or chats."
              )
            }
            checked={speaks && !mute}
            disabled={mute}
            onCheckedChange={setSpeaks}
          />
        )}
      </Form>
    </Subpage>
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

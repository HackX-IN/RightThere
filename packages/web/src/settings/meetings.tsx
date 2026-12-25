import { NotebookPen, Plus, Video } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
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
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { ListenError, startListening } from "../voice/listen-client.ts";
import { TranscriptLine } from "../voice/stage.tsx";
import {
  SettingsCard,
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
import { FormActions, FormCard, Subpage } from "./subpage.tsx";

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
  const ids = { how: useId(), url: useId(), title: useId(), bot: useId(), date: useId() };
  // The next full hour, which late in the evening is tomorrow.
  const next = new Date(Date.now() + 3_600_000);
  const [how, setHow] = useState<"guest" | "listen">("guest");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState(next.toLocaleDateString("en-CA"));
  const [time, setTime] = useState(`${twoDigits(next.getHours())}:00`);
  const [speaks, setSpeaks] = useState(false);
  const bot = bots.find(({ id }) => id === botId);
  const mute = bot?.voice.kind === "system";
  const save = useSave(
    () =>
      api.meetings.add({
        url,
        title,
        botId,
        speaks: speaks && !mute,
        startsAt: when === "now" ? Date.now() : new Date(`${date}T${time}`).getTime(),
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
  const wrong = url !== "" && !zoom && !JOINABLE.test(url);
  const busy = save.isPending || listen.isPending;
  const problem = listens
    ? listen.error && listenProblem(listen.error)
    : save.error && errorText(save.error, "Could not plan it. Check the link.");
  return (
    <Subpage
      title="Send a bot to a meeting"
      description={
        listens
          ? "You join as always, in any app. The bot hears your computer and writes the notes."
          : "It joins Google Meet and Microsoft Teams as a guest, when the meeting allows guests."
      }
      leading={<AppLogo id={listens ? undefined : "meet"} fallback={Video} />}
      busy={busy}
      onBack={onBack}
    >
      <form
        className="space-y-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          (listens ? listen : save).mutate(undefined);
        }}
      >
        <FormCard>
          <Field>
            <FieldLabel htmlFor={ids.how}>How</FieldLabel>
            <OptionSelect
              id={ids.how}
              className="w-full"
              value={how}
              options={[
                { value: "guest", label: "The bot joins as a guest" },
                { value: "listen", label: "I join, the bot listens on this computer" },
              ]}
              onValueChange={setHow}
            />
          </Field>
          {listens ? null : (
            <Field>
              <FieldLabel htmlFor={ids.url}>Meeting link</FieldLabel>
              <Input
                id={ids.url}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="https://meet.google.com/abc-defg-hij"
                value={url}
                onChange={(event) => setUrl(event.target.value.trim())}
              />
              {wrong ? (
                <FieldDescription className="text-danger">
                  This is not a Google Meet or Teams link.
                </FieldDescription>
              ) : null}
              {zoom ? (
                <FieldDescription>
                  Zoom turns automated guests away.{" "}
                  <button
                    type="button"
                    className="text-link underline"
                    onClick={() => setHow("listen")}
                  >
                    Let the bot listen on this computer
                  </button>
                </FieldDescription>
              ) : null}
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor={ids.title}>Name</FieldLabel>
            <Input
              id={ids.title}
              maxLength={120}
              placeholder="Weekly planning"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.bot}>Who goes</FieldLabel>
            <OptionSelect
              id={ids.bot}
              className="w-full"
              value={botId}
              options={bots.map(({ id, name }) => ({ value: id, label: name }))}
              onValueChange={setBotId}
            />
          </Field>
          {listens ? null : (
            <Field>
              <FieldLabel htmlFor={ids.date}>When</FieldLabel>
              <div className="flex flex-wrap gap-2">
                <OptionSelect
                  aria-label="When"
                  className="w-32"
                  value={when}
                  options={[
                    { value: "now", label: "Now" },
                    { value: "later", label: "Later" },
                  ]}
                  onValueChange={setWhen}
                />
                {when === "later" ? (
                  <>
                    <Input
                      id={ids.date}
                      type="date"
                      required
                      className="w-40"
                      value={date}
                      onChange={(event) => setDate(event.target.value)}
                    />
                    <Input
                      type="time"
                      aria-label="Time"
                      required
                      className="w-28"
                      value={time}
                      onChange={(event) => setTime(event.target.value)}
                    />
                  </>
                ) : null}
              </div>
            </Field>
          )}
        </FormCard>
        {listens ? (
          <p className="px-4 text-body-sm text-ink-secondary">
            Tell everybody first that a bot is writing along. It hears your microphone and every
            sound of this computer until you stop it, so close what should not be in the notes.
          </p>
        ) : (
          <SettingsGroup>
            <SettingsSwitchRow
              label="Answer when somebody says its name"
              description={
                mute ? (
                  <>
                    Needs an ElevenLabs or Gemini voice.{" "}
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
          </SettingsGroup>
        )}
        {problem ? (
          <p role="alert" className="px-4 text-body-sm text-danger">
            {problem}
          </p>
        ) : null}
        <FormActions>
          <Button
            type="submit"
            disabled={!bot || busy || (!listens && (!url || wrong || zoom || !title.trim()))}
          >
            {listens ? "Start listening" : when === "now" ? "Join now" : "Plan it"}
          </Button>
        </FormActions>
      </form>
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
          <SettingsCard className="thin-scroll max-h-[420px] space-y-4 overflow-y-auto">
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
        description="It is deleted for good. Notes in the chat stay."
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

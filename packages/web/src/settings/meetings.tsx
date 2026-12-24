import { useQuery } from "@tanstack/react-query";
import { NotebookPen, Plus, Video } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, type Bot, errorText, useBots, useSave } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { TranscriptLine } from "../voice/stage.tsx";
import {
  SettingsCard,
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
import { FormActions, FormCard, Subpage } from "./subpage.tsx";
import { useVoice } from "./voice.tsx";

export type Meeting = Awaited<ReturnType<typeof api.meetings.list>>[number];

export const useMeetings = () =>
  useQuery({ queryKey: ["meetings"], queryFn: () => api.meetings.list() });

export const isLive = ({ status }: Meeting) =>
  status === "joining" || status === "waiting" || status === "live";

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
        <PlanPage bots={bots.data ?? []} onVoice={onVoice} onBack={() => setPlanning(false)} />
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

function PlanPage({
  bots,
  onVoice,
  onBack,
}: {
  bots: Bot[];
  onVoice: () => void;
  onBack: () => void;
}) {
  const ids = { url: useId(), title: useId(), bot: useId(), date: useId() };
  const now = new Date();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState(now.toLocaleDateString("en-CA"));
  const [time, setTime] = useState(`${twoDigits((now.getHours() + 1) % 24)}:00`);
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
  const wrong = url.trim() !== "" && !/^https:\/\/meet\.google\.com\/[a-z-]{12}/.test(url.trim());
  return (
    <Subpage
      title="Send a bot to a meeting"
      description="It works with Google Meet links that let guests ask to join."
      leading={<AppLogo id="meet" />}
      busy={save.isPending}
      onBack={onBack}
    >
      <form
        className="space-y-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate(undefined);
        }}
      >
        <FormCard>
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
                This is not a Google Meet link.
              </FieldDescription>
            ) : null}
          </Field>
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
        </FormCard>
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
        {save.isError ? (
          <p role="alert" className="px-4 text-body-sm text-danger">
            {errorText(save.error, "Could not plan it. Check the link.")}
          </p>
        ) : null}
        <FormActions>
          <Button type="submit" disabled={!url || wrong || !title.trim() || !bot || save.isPending}>
            {when === "now" ? "Join now" : "Plan it"}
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
  const remove = useSave(() => api.meetings.remove({ id: meeting.id }), onBack);
  const { threadId } = meeting;
  return (
    <Subpage
      title={meeting.title}
      description={`${MEETING_STATUS[meeting.status]} · ${new Date(meeting.startsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`}
      leading={bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={36} /> : undefined}
      onBack={onBack}
    >
      <SettingsGroup>
        {meeting.problem ? <SettingsRow label={meeting.problem} /> : null}
        <SettingsRow label="Link" description={meeting.url} />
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
      <Button
        variant="destructive-secondary"
        className="mx-4"
        disabled={remove.isPending}
        onClick={() => remove.mutate(undefined)}
      >
        {meeting.status === "planned" ? "Cancel this meeting" : "Delete the transcript"}
      </Button>
    </Subpage>
  );
}

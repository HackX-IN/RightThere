// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Plus } from "lucide-react";
import { useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { DAYS, describeRule, nextText, WEEK, WORKDAYS } from "../lib/rule.ts";
import { separatorTime } from "../lib/time.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { Form, FormField, FormPart, FormSelect } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { Switch } from "../ui/switch.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsCard, SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";
import { useChoices } from "./use-choices.ts";

type Schedule = Awaited<ReturnType<typeof api.schedules.list>>[number];
type Rule = Schedule["rule"];

const OUTCOMES = {
  missed: { text: "Missed, the computer was off", dot: "bg-warning" },
  busy: { text: "Left out, the last run was still going", dot: "bg-warning" },
  queued: { text: "Waiting", dot: "bg-blue" },
  running: { text: "Running", dot: "bg-blue animate-pulse" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Failed", dot: "bg-danger" },
  stopped: { text: "Stopped", dot: "bg-ink-tertiary" },
  gone: { text: "Its chat was deleted", dot: "bg-ink-tertiary" },
};

/** A schedule cannot wake a program that is not running, so that is said where they are made. */
function WhileOpen() {
  const { own, choose } = useChoices();
  const connection = useQuery({
    queryKey: ["connection"],
    queryFn: async () => (await desktop?.connection()) ?? null,
    enabled: desktop !== undefined,
  });
  // On another server the schedules run there, whatever this computer does.
  if (!desktop || connection.data?.kind === "remote") {
    return (
      <SettingsGroup>
        <SettingsRow label="Schedules run only while your server is running" />
      </SettingsGroup>
    );
  }
  return (
    <SettingsGroup>
      <SettingsRow
        label="Schedules run only while RightThere is open"
        description={
          own && !own.background
            ? "Closing the window quits it, unless Keep running when the window is closed is on in General."
            : "A time that passes while it is closed or the computer is off is marked as missed."
        }
      />
      {own ? (
        <SettingsSwitchRow
          label="Start with the computer"
          description={
            own.store
              ? "Turn it on in Windows Settings, under Apps, then Startup."
              : own.canLogin
                ? "Opens when you sign in."
                : "Works once RightThere is installed."
          }
          checked={own.login}
          disabled={choose.isPending || !own.canLogin}
          onCheckedChange={(login) => choose.mutate({ login })}
        />
      ) : null}
    </SettingsGroup>
  );
}

export function ScheduleSettings({ onOpen }: { onOpen: (threadId: string) => void }) {
  const schedules = useQuery({ queryKey: ["schedules"], queryFn: () => api.schedules.list() });
  const bots = useBots();
  const [editing, setEditing] = useState<Schedule | "new" | null>(null);
  const setOn = useSave((next: { id: string; on: boolean }) => api.schedules.setOn(next));
  const add = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!bots.data?.length}
      onClick={() => setEditing("new")}
    >
      <Plus aria-hidden="true" /> New schedule
    </Button>
  );
  // A single task whose time has passed is not planned any more.
  const over = ({
    rule,
    nextAt,
  }: {
    rule: { repeat: string; date?: string; time?: string };
    nextAt: number | null;
  }) =>
    nextAt === null &&
    rule.repeat === "once" &&
    Date.parse(`${rule.date}T${rule.time}`) <= Date.now();
  const all = schedules.data ?? [];
  const groups = [
    { title: "Planned", rows: all.filter((one) => !over(one)) },
    { title: "Finished", rows: all.filter(over) },
  ].filter(({ rows }) => rows.length > 0);
  return (
    <>
      <WhileOpen />
      {schedules.data?.length === 0 || schedules.isError ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "chick", color: "#f7bb32" }}
            icon={CalendarClock}
            title={schedules.isError ? "Could not load your schedules" : "Nothing planned yet"}
            action={add}
          >
            Add one here, or tell a bot: every weekday at 8, sum up my inbox.
          </EmptyState>
        </SettingsCard>
      ) : (
        groups.map(({ title, rows }, index) => (
          <SettingsGroup key={title} title={title} action={index === 0 ? add : undefined}>
            {rows.map((schedule) => {
              const bot = bots.data?.find(({ id }) => id === schedule.botId);
              return (
                <div key={schedule.id} className="flex min-h-[58px] items-center gap-3 px-4 py-2">
                  {bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} /> : null}
                  <button
                    type="button"
                    onClick={() => setEditing(schedule)}
                    className="min-w-0 flex-1 rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <span className="block truncate text-body">{schedule.title}</span>
                    <span className="block text-body-sm text-ink-secondary">
                      {describeRule(schedule.rule)}
                      {schedule.nextAt ? ` · ${nextText(schedule.nextAt)}` : ""}
                    </span>
                  </button>
                  <Switch
                    aria-label={`${schedule.title} is on`}
                    checked={schedule.nextAt !== null}
                    disabled={setOn.isPending}
                    onCheckedChange={(on) => setOn.mutate({ id: schedule.id, on })}
                  />
                </div>
              );
            })}
          </SettingsGroup>
        ))
      )}
      {setOn.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(setOn.error, "Could not change it.")}
        </p>
      ) : null}
      {editing ? (
        <SchedulePage
          schedule={editing === "new" ? null : editing}
          onBack={() => setEditing(null)}
          onOpen={onOpen}
        />
      ) : null}
    </>
  );
}

const REPEATS = [
  { value: "weekly", label: "On days of the week" },
  { value: "monthly", label: "Every month" },
  { value: "hours", label: "Every few hours" },
  { value: "once", label: "Once" },
] as const;

const tomorrow = () => new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");

function SchedulePage({
  schedule,
  onBack,
  onOpen,
}: {
  schedule: Schedule | null;
  onBack: () => void;
  onOpen: (threadId: string) => void;
}) {
  const bots = useBots();
  const [botId, setBotId] = useState(schedule?.botId ?? "");
  const [title, setTitle] = useState(schedule?.title ?? "");
  const [task, setTask] = useState(schedule?.task ?? "");
  const old = schedule?.rule;
  const [repeat, setRepeat] = useState<Rule["repeat"]>(old?.repeat ?? "weekly");
  const [time, setTime] = useState(old && "time" in old ? old.time : "08:00");
  const [days, setDays] = useState(old?.repeat === "weekly" ? old.days : WORKDAYS);
  const [day, setDay] = useState(old?.repeat === "monthly" ? old.day : 1);
  const [every, setEvery] = useState(old?.repeat === "hours" ? old.every : 3);
  const [date, setDate] = useState(old?.repeat === "once" ? old.date : tomorrow);
  const [until, setUntil] = useState((old && "until" in old ? old.until : "") ?? "");
  const [removing, setRemoving] = useState(false);
  const chosen = botId || bots.data?.[0]?.id || "";

  const rule = (): Rule => {
    if (repeat === "once") return { repeat, date, time };
    const end = until ? { until } : {};
    if (repeat === "hours") return { repeat, every, ...end };
    if (repeat === "monthly") return { repeat, day, time, ...end };
    return { repeat, days, time, ...end };
  };
  const save = useSave(async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fields = { botId: chosen, title, task, rule: rule(), zone };
    if (schedule) await api.schedules.update({ id: schedule.id, ...fields });
    else await api.schedules.add(fields);
  }, onBack);
  const remove = useSave(() => api.schedules.remove({ id: schedule?.id ?? "" }), onBack);
  const runNow = useSave(() => api.schedules.runNow({ id: schedule?.id ?? "" }));
  const problem = save.error ?? runNow.error;
  const whole = (value: number, most: number) => value >= 1 && value <= most && value % 1 === 0;
  return (
    <Subpage
      title={schedule ? schedule.title : "New schedule"}
      description="Runs while RightThere is open on the computer or server where your bots live."
      leading={<AppLogo fallback={CalendarClock} />}
      busy={save.isPending || remove.isPending}
      onBack={onBack}
    >
      <Form
        save={save}
        submit="Save"
        problem={problem && errorText(problem, "Could not save it.")}
        onSubmit={() => save.mutate(undefined)}
        onCancel={onBack}
        extra={
          schedule ? (
            <>
              <Button
                type="button"
                variant="destructive-ghost"
                size="lg"
                className="-ms-3"
                onClick={() => setRemoving(true)}
              >
                Remove
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                disabled={runNow.isPending}
                onClick={() => runNow.mutate(undefined)}
              >
                Run now
              </Button>
            </>
          ) : null
        }
        confirm={{
          asking: removing,
          question: `Remove ${schedule?.title}?`,
          description: "It no longer runs. What it wrote stays in the chat.",
          confirmLabel: "Remove",
          busy: remove.isPending,
          failed: remove.isError,
          onCancel: () => setRemoving(false),
          onConfirm: () => remove.mutate(undefined),
        }}
      >
        <FormPart>
          <FormField label="Name" missing={!title.trim() && "Give it a name."}>
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={80}
                placeholder="Morning inbox"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="What to do"
            missing={!task.trim() && "Say what the bot should do, as you would in a chat."}
          >
            {(control) => (
              <Textarea
                {...control}
                className="max-h-48 min-h-20 resize-none"
                maxLength={4000}
                placeholder="Sum up the emails since yesterday. The urgent ones first."
                value={task}
                onChange={(event) => setTask(event.target.value)}
              />
            )}
          </FormField>
          <FormField label="Bot" missing={!chosen && "Choose who does it."}>
            {(control) => (
              <FormSelect
                {...control}
                value={chosen}
                options={(bots.data ?? []).map(({ id, name }) => ({ value: id, label: name }))}
                onValueChange={setBotId}
              />
            )}
          </FormField>
        </FormPart>
        <FormPart>
          <div className="grid gap-x-3 gap-y-5 sm:grid-cols-2">
            <FormField label="When">
              {(control) => (
                <FormSelect
                  {...control}
                  value={repeat}
                  options={[...REPEATS]}
                  onValueChange={setRepeat}
                />
              )}
            </FormField>
            {repeat === "hours" ? (
              <FormField
                label="Hours between runs"
                problem={!whole(every, 24) && "Use a number from 1 to 24."}
              >
                {(control) => (
                  <Input
                    {...control}
                    type="number"
                    min={1}
                    max={24}
                    value={every || ""}
                    onChange={(event) => setEvery(Number(event.target.value))}
                  />
                )}
              </FormField>
            ) : null}
            {repeat === "monthly" ? (
              <FormField
                label="Day of the month"
                problem={!whole(day, 31) && "Use a number from 1 to 31."}
              >
                {(control) => (
                  <Input
                    {...control}
                    type="number"
                    min={1}
                    max={31}
                    value={day || ""}
                    onChange={(event) => setDay(Number(event.target.value))}
                  />
                )}
              </FormField>
            ) : null}
            {repeat === "once" ? (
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
            ) : null}
            {repeat === "hours" ? null : (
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
            )}
            {repeat === "once" ? null : (
              <FormField label="Last day" help="Leave empty to keep it running.">
                {(control) => (
                  <Input
                    {...control}
                    type="date"
                    value={until}
                    onChange={(event) => setUntil(event.target.value)}
                  />
                )}
              </FormField>
            )}
          </div>
          {repeat === "weekly" ? (
            <FormField
              label="Days"
              help={time ? `${describeRule(rule())}.` : undefined}
              missing={days.length === 0 && "Choose at least one day."}
            >
              <div className="flex gap-1.5">
                {WEEK.map((index) => {
                  const on = days.includes(index);
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setDays(on ? days.filter((one) => one !== index) : [...days, index])
                      }
                      className={`h-9 min-w-0 flex-1 rounded-lg text-body-sm font-medium outline-none transition-colors duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${on ? "bg-ink text-app" : "bg-ink/[0.06] text-ink-secondary hover:bg-ink/[0.1]"}`}
                    >
                      {DAYS[index]}
                    </button>
                  );
                })}
              </div>
            </FormField>
          ) : null}
        </FormPart>
      </Form>
      {schedule ? <Runs id={schedule.id} onOpen={onOpen} /> : null}
    </Subpage>
  );
}

function Runs({ id, onOpen }: { id: string; onOpen: (threadId: string) => void }) {
  const runs = useQuery({
    queryKey: ["schedules", id],
    queryFn: () => api.schedules.runs({ id }),
    staleTime: 0,
  });
  if (!runs.data?.length) return null;
  return (
    <SettingsGroup title="Runs" as="ul" className="text-body-sm">
      {runs.data.map((run) => {
        const state = OUTCOMES[run.outcome === "ran" ? (run.status ?? "gone") : run.outcome];
        const { threadId } = run;
        return (
          <li key={run.id} className="flex min-h-[46px] items-center gap-2.5 px-4">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${state.dot}`} />
            <span className="min-w-0 flex-1 truncate">{state.text}</span>
            <span className="shrink-0 text-ink-secondary">{separatorTime(run.at)}</span>
            {threadId ? (
              <Button variant="text" size="sm" type="button" onClick={() => onOpen(threadId)}>
                Open
              </Button>
            ) : null}
          </li>
        );
      })}
    </SettingsGroup>
  );
}

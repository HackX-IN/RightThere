// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave } from "../lib/api.ts";
import { separatorTime } from "../lib/time.ts";
import { ConfirmDialog } from "../shell/dialogs.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Field, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Switch } from "../ui/switch.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

type Schedule = Awaited<ReturnType<typeof api.schedules.list>>[number];
type Rule = Schedule["rule"];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WORKDAYS = [1, 2, 3, 4, 5];
/** The week starts on Monday, but Sunday is day 0. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function describeRule(rule: Rule): string {
  if (rule.repeat === "hours") {
    return rule.every === 1 ? "Every hour" : `Every ${rule.every} hours`;
  }
  if (rule.repeat === "once") {
    const day = new Date(`${rule.date}T00:00`).toLocaleDateString([], { dateStyle: "medium" });
    return `${day} at ${rule.time}`;
  }
  if (rule.repeat === "monthly") return `Every month on day ${rule.day} at ${rule.time}`;
  const days = WEEK.filter((day) => rule.days.includes(day));
  const which =
    days.length === 7
      ? "Every day"
      : days.join() === WORKDAYS.join()
        ? "Every weekday"
        : days.map((day) => DAYS[day]).join(", ");
  return `${which} at ${rule.time}`;
}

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

export function ScheduleSettings({ onOpen }: { onOpen: (threadId: string) => void }) {
  const schedules = useQuery({ queryKey: ["schedules"], queryFn: () => api.schedules.list() });
  const bots = useBots();
  const [editing, setEditing] = useState<Schedule | "new" | null>(null);
  const setOn = useSave((next: { id: string; on: boolean }) => api.schedules.setOn(next));
  return (
    <>
      <SettingsGroup
        title="Schedules"
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={!bots.data?.length}
            onClick={() => setEditing("new")}
          >
            <Plus aria-hidden="true" /> New schedule
          </Button>
        }
      >
        {schedules.data?.map((schedule) => {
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
                <span className="block truncate text-body-sm text-ink-secondary">
                  {describeRule(schedule.rule)}
                  {schedule.nextAt
                    ? ` · Next ${new Date(schedule.nextAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}`
                    : ""}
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
        {schedules.data?.length ? null : (
          <SettingsRow
            label={
              <span className="text-ink-secondary">
                {schedules.isError ? "Could not load your schedules." : "Nothing planned yet"}
              </span>
            }
            description={
              schedules.isError
                ? undefined
                : "Add one here, or tell a bot: every weekday at 8, sum up my inbox."
            }
          />
        )}
      </SettingsGroup>
      {setOn.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(setOn.error, "Could not change it.")}
        </p>
      ) : null}
      {editing ? (
        <ScheduleDialog
          schedule={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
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

function ScheduleDialog({
  schedule,
  onClose,
  onOpen,
}: {
  schedule: Schedule | null;
  onClose: () => void;
  onOpen: (threadId: string) => void;
}) {
  const ids = { bot: useId(), title: useId(), task: useId(), repeat: useId(), when: useId() };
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
  const [removing, setRemoving] = useState(false);
  const chosen = botId || bots.data?.[0]?.id || "";

  const rule = (): Rule => {
    if (repeat === "hours") return { repeat, every };
    if (repeat === "monthly") return { repeat, day, time };
    if (repeat === "once") return { repeat, date, time };
    return { repeat, days, time };
  };
  const save = useSave(async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fields = { botId: chosen, title, task, rule: rule(), zone };
    if (schedule) await api.schedules.update({ id: schedule.id, ...fields });
    else await api.schedules.add(fields);
  }, onClose);
  const remove = useSave(() => api.schedules.remove({ id: schedule?.id ?? "" }), onClose);
  const runNow = useSave(() => api.schedules.runNow({ id: schedule?.id ?? "" }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(undefined);
  };
  const problem = save.error ?? runNow.error;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="thin-scroll max-h-[calc(100%-2rem)] overflow-y-auto sm:max-w-[480px]">
        <form className="contents" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{schedule ? schedule.title : "New schedule"}</DialogTitle>
            <DialogDescription>
              Runs while RightThere is open on the computer or server where your bots live.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={ids.title}>Name</FieldLabel>
            <Input
              id={ids.title}
              autoFocus={!schedule}
              maxLength={80}
              placeholder="Morning inbox"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.task}>What to do</FieldLabel>
            <Textarea
              id={ids.task}
              className="max-h-48 min-h-20 resize-none"
              maxLength={4000}
              placeholder="Sum up the emails since yesterday. The urgent ones first."
              value={task}
              onChange={(event) => setTask(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.bot}>Bot</FieldLabel>
            <OptionSelect
              id={ids.bot}
              className="w-full"
              value={chosen}
              options={(bots.data ?? []).map(({ id, name }) => ({ value: id, label: name }))}
              onValueChange={setBotId}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.repeat}>When</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <OptionSelect
                id={ids.repeat}
                className="w-48"
                value={repeat}
                options={[...REPEATS]}
                onValueChange={setRepeat}
              />
              {repeat === "hours" ? (
                <Input
                  type="number"
                  aria-label="Hours between runs"
                  className="w-20"
                  min={1}
                  max={24}
                  value={every}
                  onChange={(event) => setEvery(Number(event.target.value))}
                />
              ) : (
                <Input
                  type="time"
                  aria-label="Time"
                  className="w-28"
                  required
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                />
              )}
              {repeat === "monthly" ? (
                <Input
                  type="number"
                  aria-label="Day of the month"
                  className="w-20"
                  min={1}
                  max={31}
                  value={day}
                  onChange={(event) => setDay(Number(event.target.value))}
                />
              ) : null}
              {repeat === "once" ? (
                <Input
                  type="date"
                  aria-label="Date"
                  className="w-40"
                  required
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              ) : null}
            </div>
            {repeat === "weekly" ? (
              <div className="mt-2 flex gap-1.5">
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
                      className={`h-8 flex-1 rounded-full text-label font-medium outline-none focus-visible:outline-2 focus-visible:outline-focus ${on ? "bg-ink text-app" : "bg-ink/[0.06] text-ink-secondary hover:bg-ink/[0.1]"}`}
                    >
                      {DAYS[index]}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </Field>
          {schedule ? (
            <Runs
              id={schedule.id}
              onOpen={(threadId) => {
                onClose();
                onOpen(threadId);
              }}
            />
          ) : null}
          {problem ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(problem, "Could not save it.")}
            </p>
          ) : null}
          <DialogFooter>
            {schedule ? (
              <>
                <Button
                  type="button"
                  variant="destructive-ghost"
                  className="me-auto"
                  onClick={() => setRemoving(true)}
                >
                  Remove
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={runNow.isPending}
                  onClick={() => runNow.mutate(undefined)}
                >
                  Run now
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              disabled={
                save.isPending ||
                !title.trim() ||
                !task.trim() ||
                !chosen ||
                (repeat === "weekly" && days.length === 0)
              }
            >
              Save
            </Button>
          </DialogFooter>
        </form>
        {removing ? (
          <ConfirmDialog
            title={`Remove ${schedule?.title}?`}
            description="It no longer runs. What it wrote stays in the chat."
            confirmLabel="Remove"
            busy={remove.isPending}
            failed={remove.isError}
            onCancel={() => setRemoving(false)}
            onConfirm={() => remove.mutate(undefined)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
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
    <div>
      <h3 className="mb-1 text-body-sm font-medium">Runs</h3>
      <ul className="thin-scroll settings-card max-h-44 divide-y-[0.5px] divide-edge overflow-y-auto rounded-xl bg-menu text-body-sm">
        {runs.data.map((run) => {
          const state = OUTCOMES[run.outcome === "ran" ? (run.status ?? "gone") : run.outcome];
          const { threadId } = run;
          return (
            <li key={run.id} className="flex min-h-9 items-center gap-2 px-3">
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
      </ul>
    </div>
  );
}

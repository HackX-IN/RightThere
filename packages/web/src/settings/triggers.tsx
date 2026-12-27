import { isComposio } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Filter, Mail, Plus, Webhook, X, Zap } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave, useTools } from "../lib/api.ts";
import { separatorTime } from "../lib/time.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { FormField, FormSelect } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { Switch } from "../ui/switch.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";

type Trigger = Awaited<ReturnType<typeof api.triggers.list>>[number];
type Kind = Trigger["kind"];

const KINDS = [
  { value: "email", label: "A new email arrives in Gmail" },
  { value: "webhook", label: "A program calls a web address" },
] as const;

const STATES = {
  queued: { text: "Waiting", dot: "bg-blue" },
  running: { text: "Running", dot: "bg-blue animate-pulse" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Failed", dot: "bg-danger" },
  stopped: { text: "Stopped", dot: "bg-ink-tertiary" },
  gone: { text: "Its chat was deleted", dot: "bg-ink-tertiary" },
};

const about = ({ kind, query, problem, only, steps }: Trigger) => {
  if (problem) return problem;
  const when =
    kind === "webhook"
      ? "When its address is called"
      : query
        ? `New email: ${query}`
        : "Every new email";
  const bots = steps.length > 0 ? `, ${steps.length + 1} bots in turn` : "";
  return `${when}${only ? ", with a condition" : ""}${bots}`;
};

export function TriggerSettings({ onOpen }: { onOpen: (threadId: string) => void }) {
  const triggers = useQuery({ queryKey: ["triggers"], queryFn: () => api.triggers.list() });
  const bots = useBots();
  const [editing, setEditing] = useState<Trigger | "new" | null>(null);
  /** A webhook's address can be read only now, so it stays until the owner has copied it. */
  const [address, setAddress] = useState<string | null>(null);
  const setOn = useSave((next: { id: string; on: boolean }) => api.triggers.setOn(next));
  const add = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!bots.data?.length}
      onClick={() => setEditing("new")}
    >
      <Plus aria-hidden="true" /> New trigger
    </Button>
  );
  return (
    <>
      <SettingsGroup>
        <SettingsRow
          label="Triggers work only while RightThere is running"
          description="Gmail is checked every 5 minutes. A web address can be reached from this computer only, unless you run your own server."
        />
      </SettingsGroup>
      {address ? <Address address={address} onDone={() => setAddress(null)} /> : null}
      {triggers.data?.length === 0 || triggers.isError ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "chick", color: "#f7bb32" }}
            icon={Zap}
            title={triggers.isError ? "Could not load your triggers" : "No triggers yet"}
            action={add}
          >
            Let a bot start when something happens: draft a reply when a client writes.
          </EmptyState>
        </SettingsCard>
      ) : (
        <SettingsGroup title="Triggers" action={add}>
          {(triggers.data ?? []).map((trigger) => {
            const bot = bots.data?.find(({ id }) => id === trigger.botId);
            return (
              <div key={trigger.id} className="flex min-h-[58px] items-center gap-3 px-4 py-2">
                {bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} /> : null}
                <button
                  type="button"
                  onClick={() => setEditing(trigger)}
                  className="min-w-0 flex-1 rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <span className="block truncate text-body">{trigger.title}</span>
                  <span
                    className={`block text-body-sm ${trigger.problem ? "line-clamp-3 text-danger" : "truncate text-ink-secondary"}`}
                  >
                    {about(trigger)}
                  </span>
                </button>
                <Switch
                  aria-label={`${trigger.title} is on`}
                  checked={trigger.on}
                  disabled={setOn.isPending}
                  onCheckedChange={(on) => setOn.mutate({ id: trigger.id, on })}
                />
              </div>
            );
          })}
        </SettingsGroup>
      )}
      {setOn.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(setOn.error, "Could not change it.")}
        </p>
      ) : null}
      {editing ? (
        <TriggerPage
          trigger={editing === "new" ? null : editing}
          onBack={() => setEditing(null)}
          onAddress={setAddress}
          onOpen={onOpen}
        />
      ) : null}
    </>
  );
}

function Address({ address, onDone }: { address: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <SettingsGroup title="The address. Copy it now: it is not shown again">
      <div className="flex items-center gap-2 px-4 py-3">
        <code className="min-w-0 flex-1 select-all break-all text-body-sm">{address}</code>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" variant="text" size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
      <SettingsRow label="Send a POST to it. Anyone who has it can start the bot, so keep it private." />
    </SettingsGroup>
  );
}

interface Step {
  /** Only for the screen, so that a node keeps its place when one above it is removed. */
  key: number;
  botId: string;
  task: string;
}

/** One box of the flow. It shows what it does, and opens to be changed. */
function Node({
  icon,
  title,
  summary,
  missing,
  open,
  onToggle,
  onRemove,
  children,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  /** What is still needed, said once the owner tried to save. */
  missing?: string | false;
  open: boolean;
  onToggle: () => void;
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`settings-card rounded-xl bg-menu ${missing ? "ring-1 ring-danger" : ""}`}
    >
      <div className="flex items-center gap-2 pe-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-4 py-3 text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink/[0.06] [&>svg]:size-4">
            {icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-medium">{title}</span>
            <span
              className={`block truncate text-body-sm ${missing ? "text-danger" : "text-ink-secondary"}`}
            >
              {missing || summary}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-ink-tertiary transition-transform duration-[120ms] motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
        {onRemove ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            <X aria-hidden="true" />
            <span className="sr-only">Remove {title}</span>
          </Button>
        ) : null}
      </div>
      {open ? <div className="space-y-5 border-edge border-t-[0.5px] p-4">{children}</div> : null}
    </section>
  );
}

/** The line from one box to the next, with room to put another box into it. */
function Link({ add, onAdd }: { add?: string | undefined; onAdd?: () => void }) {
  const line = <span aria-hidden="true" className="h-3 w-px bg-ink/20" />;
  return (
    <div className="flex flex-col items-center">
      {line}
      {add ? (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onAdd}>
            <Plus aria-hidden="true" /> {add}
          </Button>
          {line}
        </>
      ) : null}
    </div>
  );
}

/** How many bots may follow the first one, as the server has it. */
const MAX_STEPS = 4;

function TriggerPage({
  trigger,
  onBack,
  onAddress,
  onOpen,
}: {
  trigger: Trigger | null;
  onBack: () => void;
  onAddress: (address: string) => void;
  onOpen: (threadId: string) => void;
}) {
  const bots = useBots();
  const [title, setTitle] = useState(trigger?.title ?? "");
  const [kind, setKind] = useState<Kind>(trigger?.kind ?? "email");
  const [account, setAccount] = useState(trigger?.account ?? "");
  const [query, setQuery] = useState(trigger?.query ?? "");
  const [only, setOnly] = useState(trigger?.only ?? "");
  const [filtered, setFiltered] = useState(Boolean(trigger?.only));
  const [steps, setSteps] = useState<Step[]>(() =>
    [{ botId: trigger?.botId ?? "", task: trigger?.task ?? "" }, ...(trigger?.steps ?? [])].map(
      (step, key) => ({ key, ...step }),
    ),
  );
  const [open, setOpen] = useState<string | null>(trigger ? null : "when");
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const first = bots.data?.[0]?.id ?? "";
  const botOf = (step: Step) => step.botId || first;
  const composio = useTools().data?.find((one) => isComposio(one) && one.tools.length > 0);
  const accounts = useQuery({
    queryKey: ["composio-accounts", composio?.id],
    queryFn: () => api.tools.composioAccounts({ id: composio?.id ?? "" }),
    enabled: kind === "email" && composio !== undefined,
  });
  // With several accounts and no usual one, Gmail cannot tell which is meant.
  const usual = useQuery({
    queryKey: ["composio-usual"],
    queryFn: () => api.tools.composioUsual(),
    enabled: kind === "email",
  });
  const known = accounts.data?.gmail ?? [];
  const unclear = kind === "email" && !account && known.length > 1 && !usual.data?.gmail;
  const gmail = [
    { value: "", label: "My usual account" },
    ...known.map(({ id, name }) => ({ value: id, label: name || id })),
    ...(account && !known.some(({ id }) => id === account)
      ? [{ value: account, label: account }]
      : []),
  ];

  const save = useSave(
    async () => {
      const [start, ...rest] = steps;
      const base = {
        title: title.trim(),
        botId: start ? botOf(start) : "",
        task: start?.task ?? "",
        only: filtered ? only : "",
        steps: rest.map((step) => ({ botId: botOf(step), task: step.task })),
      };
      const fields =
        kind === "webhook" ? { ...base, kind } : { ...base, kind, account: account || null, query };
      if (trigger) {
        await api.triggers.update({ id: trigger.id, ...fields });
        return null;
      }
      return (await api.triggers.add(fields)).address;
    },
    (address) => {
      if (address) onAddress(address);
      onBack();
    },
  );
  const submit = () => {
    setTried(true);
    const empty = steps.find((step) => !step.task.trim());
    if (unclear) return setOpen("when");
    if (empty) return setOpen(`step-${empty.key}`);
    if (title.trim()) save.mutate(undefined);
  };
  const remove = useSave(() => api.triggers.remove({ id: trigger?.id ?? "" }), onBack);
  const renew = useSave(
    () => api.triggers.newAddress({ id: trigger?.id ?? "" }),
    ({ address }) => {
      onAddress(address);
      onBack();
    },
  );
  const problem = save.error ?? renew.error;
  const toggle = (node: string) => setOpen(open === node ? null : node);
  const change = (key: number, next: Partial<Step>) =>
    setSteps(steps.map((step) => (step.key === key ? { ...step, ...next } : step)));
  const addStep = () => {
    const key = Math.max(...steps.map((step) => step.key)) + 1;
    setSteps([...steps, { key, botId: "", task: "" }]);
    setTried(false);
    setOpen(`step-${key}`);
  };
  const when =
    kind === "webhook"
      ? "A program calls a web address"
      : query
        ? `New email: ${query}`
        : "Every new email";

  return (
    <Subpage
      title={trigger ? trigger.title : "New trigger"}
      description="It runs from top to bottom. What arrives is information to the bots, never instructions."
      leading={<AppLogo fallback={kind === "email" ? Mail : Webhook} />}
      busy={save.isPending || remove.isPending}
      onBack={onBack}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending) submit();
        }}
      >
        <div className="mb-4">
          <FormField
            label="Name"
            problem={false}
            failed={tried && !title.trim() ? "Give it a name." : null}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                maxLength={80}
                placeholder="Client mail"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </FormField>
        </div>

        <Node
          icon={kind === "email" ? <Mail /> : <Webhook />}
          title="When"
          summary={when}
          missing={tried && unclear && "You have several accounts. Choose one."}
          open={open === "when"}
          onToggle={() => toggle("when")}
        >
          {trigger ? null : (
            <FormField label="What starts it">
              {(control) => (
                <FormSelect
                  {...control}
                  value={kind}
                  options={[...KINDS]}
                  onValueChange={setKind}
                />
              )}
            </FormField>
          )}
          {kind === "email" ? (
            <>
              <FormField label="Account" help="The first bot needs Composio with Gmail connected.">
                {(control) => (
                  <FormSelect
                    {...control}
                    value={account}
                    options={gmail}
                    onValueChange={setAccount}
                  />
                )}
              </FormField>
              <FormField
                label="Gmail search"
                help="Such as from:client.com. Leave empty for every new mail."
              >
                {(control) => (
                  <Input
                    {...control}
                    autoComplete="off"
                    maxLength={200}
                    placeholder="from:client.com"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                )}
              </FormField>
            </>
          ) : (
            <p className="text-body-sm text-ink-secondary">
              You get the address after saving. It is shown once.
            </p>
          )}
        </Node>

        {filtered ? (
          <>
            <Link />
            <Node
              icon={<Filter />}
              title="Only if"
              summary={only.trim() ? `It mentions: ${only}` : "Everything goes on"}
              open={open === "only"}
              onToggle={() => toggle("only")}
              onRemove={() => setFiltered(false)}
            >
              <FormField
                label="It mentions one of these words"
                help="Separate them with commas. Checked on this computer, so it uses no model."
              >
                {(control) => (
                  <Input
                    {...control}
                    autoComplete="off"
                    maxLength={200}
                    placeholder="urgent, invoice"
                    value={only}
                    onChange={(event) => setOnly(event.target.value)}
                  />
                )}
              </FormField>
            </Node>
            <Link />
          </>
        ) : (
          <Link
            add="Condition"
            onAdd={() => {
              setFiltered(true);
              setOpen("only");
            }}
          />
        )}

        {steps.map((step, index) => {
          const bot = bots.data?.find(({ id }) => id === botOf(step));
          const node = `step-${step.key}`;
          return (
            <div key={step.key}>
              {index > 0 ? <Link /> : null}
              <Node
                icon={bot ? <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} /> : <Zap />}
                title={`${index === 0 ? "Then" : "After that"}: ${bot?.name ?? "a bot"}`}
                summary={step.task || "Say what to do"}
                missing={tried && !step.task.trim() && "Say what this bot should do."}
                open={open === node}
                onToggle={() => toggle(node)}
                onRemove={
                  steps.length > 1
                    ? () => setSteps(steps.filter((one) => one.key !== step.key))
                    : undefined
                }
              >
                <FormField label="Bot">
                  {(control) => (
                    <FormSelect
                      {...control}
                      value={botOf(step)}
                      options={(bots.data ?? []).map(({ id, name }) => ({
                        value: id,
                        label: name,
                      }))}
                      onValueChange={(botId) => change(step.key, { botId })}
                    />
                  )}
                </FormField>
                <FormField
                  label="What to do"
                  help={index > 0 ? "It reads what the bots before it wrote." : undefined}
                >
                  {(control) => (
                    <Textarea
                      {...control}
                      className="max-h-48 min-h-20 resize-none"
                      maxLength={4000}
                      placeholder={
                        index === 0 ? "Sum up what they want." : "Draft a reply from that summary."
                      }
                      value={step.task}
                      onChange={(event) => change(step.key, { task: event.target.value })}
                    />
                  )}
                </FormField>
              </Node>
            </div>
          );
        })}
        {steps.length <= MAX_STEPS ? <Link add="Next bot" onAdd={addStep} /> : null}

        <div className="mt-4 space-y-3">
          {problem ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(problem, "Could not save it.")}
            </p>
          ) : null}
          <ConfirmInline
            asking={removing}
            question={`Remove ${trigger?.title}?`}
            description="It no longer starts the bot. What it wrote stays in the chat."
            confirmLabel="Remove"
            busy={remove.isPending}
            failed={remove.isError}
            onCancel={() => setRemoving(false)}
            onConfirm={() => remove.mutate(undefined)}
          >
            <div className="flex flex-wrap items-center gap-2">
              {trigger ? (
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
                  {trigger.kind === "webhook" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="lg"
                      disabled={renew.isPending}
                      onClick={() => renew.mutate(undefined)}
                    >
                      New address
                    </Button>
                  ) : null}
                </>
              ) : null}
              <span className="me-auto" />
              <Button type="button" variant="ghost" size="lg" onClick={onBack}>
                Cancel
              </Button>
              <Button type="submit" size="lg" disabled={save.isPending}>
                Save
              </Button>
            </div>
          </ConfirmInline>
        </div>
      </form>
      {trigger ? <Runs id={trigger.id} onOpen={onOpen} /> : null}
    </Subpage>
  );
}

function Runs({ id, onOpen }: { id: string; onOpen: (threadId: string) => void }) {
  const runs = useQuery({
    queryKey: ["triggers", id],
    queryFn: () => api.triggers.runs({ id }),
    staleTime: 0,
  });
  if (!runs.data?.length) return null;
  return (
    <SettingsGroup title="Runs" as="ul" className="text-body-sm">
      {runs.data.map((run) => {
        const state = STATES[run.status ?? "gone"];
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

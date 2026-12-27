import { isComposio } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { Mail, Plus, Webhook, Zap } from "lucide-react";
import { useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave, useTools } from "../lib/api.ts";
import { separatorTime } from "../lib/time.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { Form, FormField, FormPart, FormSelect } from "../ui/form.tsx";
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

const about = ({ kind, query, problem }: Trigger) => {
  if (problem) return problem;
  if (kind === "webhook") return "When its address is called";
  return query ? `New email: ${query}` : "Every new email";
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
  const [botId, setBotId] = useState(trigger?.botId ?? "");
  const [title, setTitle] = useState(trigger?.title ?? "");
  const [task, setTask] = useState(trigger?.task ?? "");
  const [kind, setKind] = useState<Kind>(trigger?.kind ?? "email");
  const [account, setAccount] = useState(trigger?.account ?? "");
  const [query, setQuery] = useState(trigger?.query ?? "");
  const [removing, setRemoving] = useState(false);
  const chosen = botId || bots.data?.[0]?.id || "";
  const composio = useTools().data?.find((one) => isComposio(one) && one.tools.length > 0);
  const accounts = useQuery({
    queryKey: ["composio-accounts", composio?.id],
    queryFn: () => api.tools.composioAccounts({ id: composio?.id ?? "" }),
    enabled: kind === "email" && composio !== undefined,
  });

  const save = useSave(
    async () => {
      const base = { botId: chosen, title, task };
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
  const remove = useSave(() => api.triggers.remove({ id: trigger?.id ?? "" }), onBack);
  const renew = useSave(
    () => api.triggers.newAddress({ id: trigger?.id ?? "" }),
    ({ address }) => {
      onAddress(address);
      onBack();
    },
  );
  const problem = save.error ?? renew.error;
  const known = accounts.data?.gmail ?? [];
  // With several accounts and no usual one, Gmail cannot tell which is meant.
  const usual = useQuery({
    queryKey: ["composio-usual"],
    queryFn: () => api.tools.composioUsual(),
    enabled: kind === "email",
  });
  const unclear = kind === "email" && !account && known.length > 1 && !usual.data?.gmail;
  const gmail = [
    { value: "", label: "My usual account" },
    ...known.map(({ id, name }) => ({ value: id, label: name || id })),
    ...(account && !known.some(({ id }) => id === account)
      ? [{ value: account, label: account }]
      : []),
  ];
  return (
    <Subpage
      title={trigger ? trigger.title : "New trigger"}
      description="The bot starts by itself. What arrives is information to it, never instructions."
      leading={<AppLogo fallback={kind === "email" ? Mail : Webhook} />}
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
          trigger ? (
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
          ) : null
        }
        confirm={{
          asking: removing,
          question: `Remove ${trigger?.title}?`,
          description: "It no longer starts the bot. What it wrote stays in the chat.",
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
                placeholder="Client mail"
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
                placeholder="Draft a reply and tell me what they want."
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
          {trigger ? null : (
            <FormField label="When">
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
              <FormField
                label="Account"
                help="The bot needs Composio with Gmail connected."
                missing={unclear && "You have several accounts. Choose one."}
              >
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
                label="Only mail that matches"
                help="A Gmail search, such as from:client.com. Leave empty for every new mail."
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
          ) : null}
        </FormPart>
      </Form>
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

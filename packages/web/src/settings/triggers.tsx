import { isComposio } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { Filter, Plus, Sparkles, SquarePen, Zap } from "lucide-react";
import { useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave, useTools } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { separatorTime } from "../lib/time.ts";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { FormField, FormSelect } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { Switch } from "../ui/switch.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";
import { Subpage } from "./subpage.tsx";
import {
  FlowLink,
  FlowNode,
  FlowStrip,
  isLiveRun,
  KindLogo,
  type Progress,
  progressOf,
} from "./trigger-flow.tsx";
import {
  BEFORE,
  KINDS,
  type Kind,
  RECIPES,
  type Recipe,
  SOURCES,
  STATES,
  type Trigger,
} from "./trigger-kinds.ts";

const about = ({ kind, query, problem, only }: Trigger) =>
  problem ?? `${SOURCES[kind].about(query)}${only ? `, if it mentions ${only}` : ""}`;

export function TriggerSettings({ onOpen }: { onOpen: (threadId: string) => void }) {
  const triggers = useQuery({
    queryKey: ["triggers"],
    queryFn: () => api.triggers.list(),
    // The end of a reply is told about its own chat only.
    refetchInterval: ({ state }) =>
      state.data?.some(({ last }) => isLiveRun(last)) ? 1500 : false,
  });
  const bots = useBots();
  const [editing, setEditing] = useState<Trigger | Recipe | "new" | "scratch" | null>(null);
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
          description="They look every 5 minutes. A web address can be reached from this computer only, unless you run your own server."
        />
      </SettingsGroup>
      {address ? <Address address={address} onDone={() => setAddress(null)} /> : null}
      {triggers.isError ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "chick", color: "#f7bb32" }}
            icon={Zap}
            title="Could not load your triggers"
          />
        </SettingsCard>
      ) : triggers.data?.length === 0 ? (
        <>
          <SettingsCard>
            <EmptyState
              look={{ kind: "chick", color: "#f7bb32" }}
              icon={Zap}
              title="Let work start by itself"
            >
              Something happens, and your bots take it from there, one after the other. Start with a
              ready one and change what you like.
            </EmptyState>
          </SettingsCard>
          <Gallery disabled={!bots.data?.length} onPick={setEditing} />
        </>
      ) : (
        <SettingsGroup title="Triggers" action={add} as="ul">
          {(triggers.data ?? []).map((trigger) => {
            const { last } = trigger;
            const state = last && STATES[last.status ?? "gone"];
            return (
              <li key={trigger.id} className="relative px-4 py-3.5">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => setEditing(trigger)}
                    // The whole row opens it, and the switch stays a button of its own.
                    className="min-w-0 flex-1 rounded-lg text-start outline-none after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <span className="block truncate text-body font-medium">{trigger.title}</span>
                    <span
                      className={`block text-body-sm ${trigger.problem ? "line-clamp-3 text-danger" : "truncate text-ink-secondary"}`}
                    >
                      {about(trigger)}
                    </span>
                  </button>
                  <Switch
                    className="relative z-1 mt-0.5"
                    aria-label={`${trigger.title} is on`}
                    checked={trigger.on}
                    disabled={setOn.isPending}
                    onCheckedChange={(on) => setOn.mutate({ id: trigger.id, on })}
                  />
                </div>
                <div className="mt-3 flex items-end justify-between gap-3">
                  <span className={trigger.on ? "" : "opacity-50 saturate-50"}>
                    <FlowStrip trigger={trigger} bots={bots.data ?? []} />
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-body-sm text-ink-secondary">
                    {state ? (
                      <>
                        <span aria-hidden="true" className={`size-2 rounded-full ${state.dot}`} />
                        {state.text} · {separatorTime(last.at)}
                      </>
                    ) : (
                      "Not run yet"
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </SettingsGroup>
      )}
      {setOn.isError ? (
        <p role="alert" className="text-body-sm text-danger">
          {errorText(setOn.error, "Could not change it.")}
        </p>
      ) : null}
      {editing === "new" ? (
        <Subpage
          title="New trigger"
          description="Start with a ready workflow, or from nothing."
          onBack={() => setEditing(null)}
        >
          <Gallery onPick={setEditing} />
        </Subpage>
      ) : editing ? (
        <TriggerPage
          trigger={typeof editing === "object" && "id" in editing ? editing : null}
          recipe={typeof editing === "object" && "tasks" in editing ? editing : null}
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

/** Workflows that are ready but for the details. */
function Gallery({
  disabled = false,
  onPick,
}: {
  disabled?: boolean;
  onPick: (picked: Recipe | "scratch") => void;
}) {
  const card =
    "recipe-card flex flex-col gap-2.5 rounded-2xl p-3.5 text-start outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50";
  return (
    <ul className="grid grid-cols-2 gap-2.5 max-[40rem]:grid-cols-1" aria-label="Ready workflows">
      {RECIPES.map((recipe) => (
        <li key={recipe.title} className="grid">
          <button type="button" disabled={disabled} className={card} onClick={() => onPick(recipe)}>
            <span aria-hidden="true" className="flex items-center">
              <KindLogo kind={recipe.kind} />
              {recipe.tasks.map((task) => (
                <span key={task} className="contents">
                  <span className="flow-line-across" />
                  <span className="grid size-7 place-items-center rounded-full bg-ink/[0.06] text-ink-secondary">
                    <Sparkles className="size-3.5" />
                  </span>
                </span>
              ))}
            </span>
            <span>
              <span className="block text-body font-medium">{recipe.title}</span>
              <span className="mt-0.5 block text-body-sm text-ink-secondary">{recipe.about}</span>
            </span>
          </button>
        </li>
      ))}
      <li className="col-span-full grid">
        <button
          type="button"
          disabled={disabled}
          className={`${card} recipe-scratch flex-row items-center`}
          onClick={() => onPick("scratch")}
        >
          <SquarePen aria-hidden="true" className="size-4 text-ink-secondary" />
          <span className="text-body font-medium">Start from scratch</span>
        </button>
      </li>
    </ul>
  );
}

interface Step {
  /** Only for the screen, so that a node keeps its place when one above it is removed. */
  key: number;
  botId: string;
  task: string;
}

/** How many bots may follow the first one, as the server has it. */
const MAX_STEPS = 4;

function TriggerPage({
  trigger,
  recipe,
  onBack,
  onAddress,
  onOpen,
}: {
  trigger: Trigger | null;
  /** What a new one starts with. */
  recipe: Recipe | null;
  onBack: () => void;
  onAddress: (address: string) => void;
  onOpen: (threadId: string) => void;
}) {
  const bots = useBots();
  const [title, setTitle] = useState(trigger?.title ?? recipe?.title ?? "");
  const [kind, setKind] = useState<Kind>(trigger?.kind ?? recipe?.kind ?? "email");
  const [picking, setPicking] = useState(!trigger && !recipe);
  const [account, setAccount] = useState(trigger?.account ?? "");
  const [query, setQuery] = useState(trigger?.query ?? recipe?.query ?? "");
  const { app, field } = SOURCES[kind];
  const [only, setOnly] = useState(trigger?.only ?? "");
  const [filtered, setFiltered] = useState(Boolean(trigger?.only));
  const [steps, setSteps] = useState<Step[]>(() => {
    const first = { botId: trigger?.botId ?? "", task: trigger?.task ?? "" };
    const ready = recipe?.tasks.map((task) => ({ botId: "", task }));
    return (ready ?? [first, ...(trigger?.steps ?? [])]).map((step, key) => ({ key, ...step }));
  });
  const [open, setOpen] = useState<string | null>(trigger ? null : "when");
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const first = bots.data?.[0]?.id ?? "";
  const botOf = (step: Step) => step.botId || first;
  const composio = useTools().data?.find((one) => isComposio(one) && one.tools.length > 0);
  const accounts = useQuery({
    queryKey: ["composio-accounts", composio?.id],
    queryFn: () => api.tools.composioAccounts({ id: composio?.id ?? "" }),
    enabled: app !== undefined && composio !== undefined,
  });
  // With several accounts and no usual one, the app cannot tell which is meant.
  const usual = useQuery({
    queryKey: ["composio-usual"],
    queryFn: () => api.tools.composioUsual(),
    enabled: app !== undefined,
  });
  const known = accounts.data?.[app?.slug ?? ""] ?? [];
  const unclear = app !== undefined && !account && known.length > 1 && !usual.data?.[app.slug];
  const accountOptions = [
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
      const mine = account || null;
      const fields =
        kind === "webhook"
          ? { ...base, kind }
          : kind === "page" || kind === "folder"
            ? { ...base, kind, query }
            : kind === "calendar"
              ? { ...base, kind, account: mine, query: query as "10" | "30" | "60" }
              : { ...base, kind, account: mine, query };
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
    if (unclear || lacking) return setOpen("when");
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
  const lacking = !query.trim() && field?.needed;
  const when = lacking ? SOURCES[kind].label : SOURCES[kind].about(query);
  const choose = (next: Kind) => {
    setKind(next);
    setPicking(false);
    // What was typed for one app means nothing to another.
    setAccount("");
    setQuery(next === "calendar" ? "10" : "");
  };
  const pickFolder = async () => {
    const folder = await desktop?.chooseFolder?.();
    if (folder) setQuery(folder);
  };
  const mark = <KindLogo kind={kind} />;
  const runs = useQuery({
    queryKey: ["triggers", trigger?.id],
    queryFn: () => api.triggers.runs({ id: trigger?.id ?? "" }),
    enabled: trigger !== null,
    staleTime: 0,
    refetchInterval: ({ state }) => (isLiveRun(state.data?.[0]) ? 1000 : false),
  });
  /** The run that was the newest when this page was opened. Only later ones light up the flow. */
  const [before] = useState(trigger?.last?.id ?? 0);
  const newest = runs.data?.[0];
  const run = newest && (isLiveRun(newest) || newest.id > before) ? newest : undefined;
  const live = isLiveRun(run);
  const tryOut = useSave(() => api.triggers.tryOut({ id: trigger?.id ?? "" }));
  const moveUp = (index: number) => {
    const next = [...steps];
    next.splice(index - 1, 2, ...next.slice(index - 1, index + 1).reverse());
    setSteps(next);
  };

  return (
    <Subpage
      title={trigger ? trigger.title : "New trigger"}
      description="It runs from top to bottom. What arrives is information to the bots, never instructions."
      leading={mark}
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

        <div className="flow-canvas">
          <FlowNode
            icon={mark}
            progress={run && "done"}
            title="When"
            summary={when}
            missing={
              tried && (unclear ? "You have several accounts. Choose one." : lacking || false)
            }
            open={open === "when"}
            onToggle={() => toggle("when")}
          >
            {trigger ? null : !picking ? (
              <div className="flex items-center gap-3 rounded-xl bg-ink/[0.04] p-2.5">
                <KindLogo kind={kind} />
                <span className="min-w-0 flex-1 text-body">{SOURCES[kind].label}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPicking(true)}>
                  Change
                </Button>
              </div>
            ) : (
              <fieldset>
                <legend className="mb-2 text-body-sm font-medium">What starts it</legend>
                <div className="grid grid-cols-2 gap-2 max-[34rem]:grid-cols-1">
                  {KINDS.map((one) => {
                    return (
                      <label
                        key={one}
                        className="flex min-h-[52px] cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-body-sm ring-[0.5px] ring-ink/15 transition-colors duration-150 hover:bg-ink/[0.04] has-checked:bg-ink/[0.06] has-checked:ring-[1.5px] has-checked:ring-focus has-focus-visible:outline-2 has-focus-visible:outline-focus"
                      >
                        <input
                          type="radio"
                          name="trigger-kind"
                          className="sr-only"
                          checked={kind === one}
                          onChange={() => choose(one)}
                          // The one that is chosen already gives no change.
                          onClick={() => kind === one && setPicking(false)}
                        />
                        <KindLogo kind={one} className="size-8" />
                        {SOURCES[one].label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {app ? (
              <FormField
                label="Account"
                help={`The first bot needs Composio with ${app.name} connected.`}
              >
                {(control) => (
                  <FormSelect
                    {...control}
                    value={account}
                    options={accountOptions}
                    onValueChange={setAccount}
                  />
                )}
              </FormField>
            ) : null}
            {kind === "calendar" ? (
              <FormField label="How long before">
                {(control) => (
                  <FormSelect
                    {...control}
                    value={query}
                    options={BEFORE}
                    onValueChange={setQuery}
                  />
                )}
              </FormField>
            ) : null}
            {field ? (
              <FormField
                label={field.label}
                help={field.help}
                failed={tried && lacking ? lacking : null}
              >
                {(control) => (
                  <div className="flex gap-2">
                    <Input
                      {...control}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={kind === "page" || kind === "folder" ? 1000 : 200}
                      placeholder={field.placeholder}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    {kind === "folder" && desktop?.chooseFolder ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="lg"
                        onClick={() => void pickFolder()}
                      >
                        Choose
                      </Button>
                    ) : null}
                  </div>
                )}
              </FormField>
            ) : null}
            {kind === "webhook" ? (
              <p className="text-body-sm text-ink-secondary">
                You get the address after saving. It is shown once.
              </p>
            ) : null}
          </FlowNode>

          {filtered ? (
            <>
              <FlowLink />
              <FlowNode
                progress={run && "done"}
                icon={
                  <span className="grid size-9 place-items-center rounded-[10px] bg-warning/12 text-warning">
                    <Filter aria-hidden="true" className="size-4.5" />
                  </span>
                }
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
              </FlowNode>
              <FlowLink live={live && run?.step === 0} />
            </>
          ) : (
            <FlowLink
              add="Condition"
              live={live && run?.step === 0}
              onAdd={() => {
                setFiltered(true);
                setOpen("only");
              }}
            />
          )}

          {steps.map((step, index) => {
            const bot = bots.data?.find(({ id }) => id === botOf(step));
            const node = `step-${step.key}`;
            const progress: Progress = progressOf(run, index);
            return (
              <div key={step.key}>
                {index > 0 ? <FlowLink live={live && run?.step === index} /> : null}
                <FlowNode
                  icon={
                    bot ? (
                      <BotAvatar
                        look={readLook(bot.avatar, bot.id)}
                        size={36}
                        mood={progress === "running" ? "writing" : "idle"}
                      />
                    ) : (
                      <Zap className="size-5" />
                    )
                  }
                  progress={progress}
                  onUp={index > 0 ? () => moveUp(index) : undefined}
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
                          index === 0
                            ? "Sum up what they want."
                            : "Draft a reply from that summary."
                        }
                        value={step.task}
                        onChange={(event) => change(step.key, { task: event.target.value })}
                      />
                    )}
                  </FormField>
                </FlowNode>
              </div>
            );
          })}
          {steps.length <= MAX_STEPS ? <FlowLink end add="Next bot" onAdd={addStep} /> : null}
        </div>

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
      {trigger ? (
        <SettingsGroup
          title="Runs"
          as="ul"
          className="text-body-sm"
          action={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={live || tryOut.isPending || !trigger.on}
              onClick={() => tryOut.mutate(undefined)}
            >
              <Zap aria-hidden="true" /> {live || tryOut.isPending ? "Working…" : "Try it now"}
            </Button>
          }
        >
          {tryOut.isError ? (
            <li role="alert" className="px-4 py-3 text-danger">
              {errorText(tryOut.error, "It did not start. Try again.")}
            </li>
          ) : null}
          {runs.data?.length ? null : (
            <li className="px-4 py-3 text-ink-secondary">
              Not run yet. Try it with the newest thing there is, as it was last saved.
            </li>
          )}
          {runs.data?.map((one) => {
            const state = STATES[one.status ?? "gone"];
            const { threadId } = one;
            const all = trigger.steps.length + 1;
            return (
              <li key={one.id} className="flex min-h-[46px] items-center gap-2.5 px-4">
                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${state.dot}`} />
                <span className="min-w-0 flex-1 truncate">
                  {state.text}
                  {all > 1 && one.status && one.step < all ? (
                    <span className="text-ink-secondary">
                      {" "}
                      · bot {one.step + 1} of {all}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-ink-secondary">{separatorTime(one.at)}</span>
                {threadId ? (
                  <Button variant="text" size="sm" type="button" onClick={() => onOpen(threadId)}>
                    Open
                  </Button>
                ) : null}
              </li>
            );
          })}
        </SettingsGroup>
      ) : null}
    </Subpage>
  );
}

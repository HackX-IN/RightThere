// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.

import { APPS, accountOf, appOf, type CatalogApp } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Code2,
  Globe,
  LoaderCircle,
  Plus,
  Search,
  SquareTerminal,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { readable } from "../chat/actions.tsx";
import { api, errorText, type ToolSource, useBots, useSave, useTools } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import {
  addressProblem,
  CopyText,
  Form,
  FormField,
  FormLink,
  FormPart,
  FormSelect,
  FormSubmit,
  SECRET_NOTE,
  SecretInput,
} from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { showBrowser } from "../work/work.ts";
import { useConnect, waitingText } from "./connect.ts";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { BUILTIN, KIND_ICON, SourceLogo, sourceLabel } from "./source-look.tsx";
import { Subpage } from "./subpage.tsx";

/** `another` adds one more account of an app that is connected already. */
type Adding = CatalogApp | { another: CatalogApp } | "mcp" | "openapi" | "program" | null;

const GROUPS = ["All", ...new Set(APPS.map(({ group }) => group))] as const;
const OWN = [
  { kind: "mcp", icon: Globe, label: "MCP server", about: "Any service with an MCP address" },
  { kind: "openapi", icon: Code2, label: "Web API", about: "From an OpenAPI description" },
  { kind: "program", icon: SquareTerminal, label: "Program", about: "On this computer" },
] as const;

export function ToolSettings() {
  const sources = useTools();
  const [adding, setAdding] = useState<Adding>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [guide, setGuide] = useState<{ app: CatalogApp; go: () => void } | null>(null);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [words, setWords] = useState("");
  const open = sources.data?.find(({ id }) => id === openId);
  const query = words.trim().toLowerCase();
  const fits = (...texts: string[]) => texts.join(" ").toLowerCase().includes(query);
  const apps = APPS.filter(
    (app) => (group === "All" || app.group === group) && fits(app.name, app.about, app.group),
  );
  const all = group === "All";
  const parts = (sources.data ?? []).filter(
    (source) =>
      all &&
      source.kind === "builtin" &&
      fits(sourceLabel(source), BUILTIN[source.target]?.about ?? ""),
  );
  const mine = (sources.data ?? []).filter(
    (source) => all && source.kind !== "builtin" && !appOf(source) && fits(source.name),
  );
  const own = all ? OWN.filter(({ label, about }) => fits(label, about)) : [];
  return (
    <>
      <div className="space-y-3">
        <SearchField
          label="Search connectors"
          hint="Search apps"
          value={words}
          onChange={setWords}
        />
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Kind of app</legend>
          {GROUPS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === group}
              onClick={() => setGroup(name)}
              className={`h-7 rounded-full px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-focus ${name === group ? "bg-ink font-medium text-app" : "bg-ink/[0.06] text-ink-secondary hover:bg-ink/[0.1] hover:text-ink"}`}
            >
              {name}
            </button>
          ))}
        </fieldset>
      </div>
      {sources.isError ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          Could not load your connectors.
        </p>
      ) : null}
      {apps.length > 0 ? (
        <Tiles title={all ? "Apps" : group}>
          {apps.map((app) => (
            <AppTile
              key={app.id}
              app={app}
              onManage={setOpenId}
              onOwnSteps={() => setAdding(app)}
              onGuide={(go) => setGuide({ app, go })}
              onAnother={() => setAdding({ another: app })}
            />
          ))}
        </Tiles>
      ) : null}
      {parts.length > 0 ? (
        <Tiles title="Part of RightThere">
          {parts.map((source) => (
            <Tile
              key={source.id}
              logo={<SourceLogo source={source} />}
              name={sourceLabel(source)}
              about={BUILTIN[source.target]?.about ?? ""}
              botIds={source.botIds}
              action={<Manage name={sourceLabel(source)} onClick={() => setOpenId(source.id)} />}
            />
          ))}
        </Tiles>
      ) : null}
      {mine.length > 0 || own.length > 0 ? (
        <Tiles title="Your own">
          {mine.map((source) => (
            <Tile
              key={source.id}
              logo={<SourceLogo source={source} />}
              name={sourceLabel(source)}
              about={source.tools.length ? source.target : "Needs a sign-in or a key"}
              botIds={source.botIds}
              connected={source.tools.length > 0}
              action={<Manage name={sourceLabel(source)} onClick={() => setOpenId(source.id)} />}
            />
          ))}
          {own.map(({ kind, icon, label, about }) => (
            <Tile
              key={kind}
              logo={<AppLogo fallback={icon} />}
              name={label}
              about={about}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Add ${label}`}
                  onClick={() => setAdding(kind)}
                >
                  Add
                </Button>
              }
            />
          ))}
        </Tiles>
      ) : null}
      {apps.length + parts.length + mine.length + own.length === 0 ? (
        <p className="px-4 py-6 text-center text-body-sm text-ink-secondary">
          Nothing fits “{words.trim()}”. Any service with an MCP address can be added under All.
        </p>
      ) : null}
      {guide ? (
        <Subpage
          title={`Connect ${guide.app.name}`}
          description={guide.app.help ?? ""}
          leading={<AppLogo id={guide.app.id} />}
          onBack={() => setGuide(null)}
        >
          <ol className="list-decimal space-y-2 px-4 pl-9 text-body-sm">
            {guide.app.steps?.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="px-4">
            <Button
              size="sm"
              onClick={() => {
                setGuide(null);
                guide.go();
              }}
            >
              Continue
            </Button>
          </div>
        </Subpage>
      ) : null}
      {adding ? (
        <AddPage
          what={adding}
          onBack={() => setAdding(null)}
          onAdded={(id) => {
            setAdding(null);
            setOpenId(id);
          }}
        />
      ) : null}
      {open ? <SourcePage source={open} onBack={() => setOpenId(null)} /> : null}
    </>
  );
}

function Tiles({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 px-4 text-body-sm font-medium">{title}</h3>
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function Manage({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" aria-label={`Manage ${name}`} onClick={onClick}>
      Manage
    </Button>
  );
}

function AppTile({
  app,
  onManage,
  onOwnSteps,
  onAnother,
  onGuide,
}: {
  app: CatalogApp;
  onManage: (id: string) => void;
  onOwnSteps: () => void;
  onAnother: () => void;
  onGuide: (go: () => void) => void;
}) {
  const accounts = (useTools().data ?? []).filter((one) => appOf(one)?.id === app.id);
  const { source, state, tooLittle, url, problem, start, cancel } = useConnect(app);
  // Only here does the owner have to fetch something from the service first.
  const steps = app.access === "key" || app.access === "client";
  const waiting = state === "waiting";
  return (
    <Tile
      logo={<AppLogo id={app.id} />}
      name={app.name}
      about={app.about}
      botIds={source?.botIds ?? []}
      connected={source !== undefined}
      action={
        source && !waiting ? (
          <Manage name={app.name} onClick={() => onManage(source.id)} />
        ) : (
          <Button
            variant="secondary"
            size="sm"
            aria-label={waiting ? `Stop connecting ${app.name}` : `Connect ${app.name}`}
            disabled={state === "busy"}
            onClick={() => {
              if (waiting) cancel();
              else if (steps) onOwnSteps();
              else if (app.steps) onGuide(() => void start());
              else void start();
            }}
          >
            {state === "busy" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : waiting ? (
              "Cancel"
            ) : (
              "Connect"
            )}
          </Button>
        )
      }
    >
      {waiting && url ? (
        <p role="status" className="mt-2.5 border-t border-edge pt-2.5 text-body-sm">
          {waitingText(app, tooLittle)} <FormLink href={url}>Open the page again</FormLink>
        </p>
      ) : null}
      {accounts.length > 0 && !waiting ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-edge pt-2.5">
          {accounts.length > 1
            ? accounts.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  aria-label={`Manage ${sourceLabel(one)}`}
                  onClick={() => onManage(one.id)}
                  className="h-6 rounded-full bg-ink/[0.06] px-2.5 text-body-sm text-ink-secondary outline-none hover:bg-ink/[0.1] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {accountOf(one.name) || "First account"}
                </button>
              ))
            : null}
          <button
            type="button"
            aria-label={`Add another ${app.name} account`}
            onClick={onAnother}
            className="ml-auto inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-body-sm text-ink-secondary outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Add account
          </button>
        </div>
      ) : null}
      {state === "unavailable" ? (
        <p role="status" className="mt-2.5 border-t border-edge pt-2.5 text-body-sm">
          One click needs Claude Code, signed in on this computer.{" "}
          <button type="button" className="underline underline-offset-2" onClick={onOwnSteps}>
            Use my own Google client
          </button>
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-2.5 text-body-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Tile>
  );
}

function Tile({
  logo,
  name,
  about,
  action,
  botIds = [],
  connected = false,
  children,
}: {
  logo: ReactNode;
  name: string;
  about: string;
  action: ReactNode;
  botIds?: string[];
  connected?: boolean;
  children?: ReactNode;
}) {
  const bots = useBots();
  const users = (bots.data ?? []).filter(({ id }) => botIds.includes(id));
  return (
    <div className="settings-card flex min-h-20 flex-col justify-center rounded-xl bg-menu px-3.5 py-3">
      <div className="flex items-center gap-3">
        {logo}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 text-body font-medium">{name}</span>
            {connected ? (
              <Check aria-label="Connected" className="size-3.5 shrink-0 text-success" />
            ) : null}
          </span>
          <span className="line-clamp-2 text-body-sm text-pretty text-ink-secondary">
            {users.length > 0 ? `On for ${users.map((bot) => bot.name).join(", ")}` : about}
          </span>
        </span>
        {action}
      </div>
      {children}
    </div>
  );
}

const toName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+|_+$/g, "")
    .slice(0, 20);

function AddPage({
  what,
  onBack,
  onAdded,
}: {
  what: Exclude<Adding, null>;
  onBack: () => void;
  onAdded: (id: string) => void;
}) {
  const another = typeof what === "object" && "another" in what;
  const preset: CatalogApp | undefined =
    typeof what !== "object" ? undefined : "another" in what ? what.another : what;
  const kind = typeof what === "object" ? "mcp" : what;
  const [account, setAccount] = useState("");
  /** Google's apps are reached with a client that the owner makes, which is asked for once. */
  const ownClient = preset?.access === "client" || preset?.access === "claude";
  const bots = useBots();
  const programs = useQuery({
    queryKey: ["programs"],
    queryFn: () => api.tools.programs(),
    enabled: kind === "program",
    staleTime: 0,
  });
  const [name, setName] = useState(preset?.id ?? "");
  const [target, setTarget] = useState(preset?.address ?? "");
  const [key, setKey] = useState("");
  const [client, setClient] = useState({ id: "", secret: "" });
  const [spec, setSpec] = useState("");
  const [read, setRead] = useState<Awaited<ReturnType<typeof api.tools.readApi>> | null>(null);
  const load = useSave(
    () => api.tools.readApi({ source: spec }),
    (found) => {
      setRead(found);
      setName((current) => current || toName(found.title));
      setTarget((current) => current || (found.server ?? ""));
    },
  );
  const add = useSave(async () => {
    const { id } = await api.tools.add({
      name: another && preset ? `${preset.id}_${toName(account)}` : name,
      kind,
      target,
      ...(read && { description: read.description }),
      ...(key.trim() && { key: key.trim() }),
      ...(client.id.trim() && { client: { id: client.id.trim(), secret: client.secret.trim() } }),
    });
    // Its own page tells the owner when it still needs a sign-in.
    await api.tools.refresh({ id }).catch(() => undefined);
    // Which bots may use a further account is the owner's choice, on its page.
    if (!another && bots.data?.length === 1 && bots.data[0]) {
      await api.tools.setBot({ id, botId: bots.data[0].id, on: true });
    }
    return id;
  }, onAdded);
  const title = preset
    ? another
      ? `Add a ${preset.name} account`
      : `Connect ${preset.name}`
    : { mcp: "Add an MCP server", openapi: "Add a web API", program: "Add a program" }[kind];
  const first = kind === "openapi" && !read;
  const problem = add.error ?? load.error;
  const busy = add.isPending || load.isPending;
  const names = programs.data?.names ?? [];
  const page = preset && ACCESS_PAGES[preset.id];
  return (
    <Subpage
      title={title}
      description={
        preset
          ? (preset.help ?? `You sign in at ${preset.name} in your browser after this.`)
          : {
              mcp: "It can read what your bots send it. Add only servers you trust.",
              openapi: "Each operation of the API becomes a tool.",
              program:
                "A program runs with your rights on this computer, so only a file here can allow one.",
            }[kind]
      }
      leading={<AppLogo id={preset?.id} fallback={KIND_ICON[kind]} />}
      busy={busy}
      onBack={onBack}
    >
      <Form
        // The second step is a form of its own, so that its first field takes the focus.
        key={first ? "read" : "add"}
        save={first ? load : add}
        submit={first ? "Read it" : "Connect"}
        problem={problem && errorText(problem, "Could not add it. The name may be taken.")}
        onSubmit={() => (first ? load : add).mutate(undefined)}
        onCancel={onBack}
      >
        {first ? (
          <FormPart>
            <FormField
              label="Address or text of the description"
              help="An OpenAPI file, as JSON or YAML."
              missing={!spec.trim() && "Paste the address or the whole text."}
            >
              {(control) => (
                <Textarea
                  {...control}
                  className="max-h-60 min-h-24 resize-none"
                  spellCheck={false}
                  placeholder="https://api.example.com/openapi.json"
                  value={spec}
                  onChange={(event) => setSpec(event.target.value)}
                />
              )}
            </FormField>
          </FormPart>
        ) : (
          <>
            {another ? (
              <FormPart>
                <FormField
                  label="Account name"
                  help="Such as Work or Personal. Your bots and approval cards show it."
                  missing={!toName(account) && "Give this account a name."}
                >
                  {(control) => (
                    <Input
                      {...control}
                      autoComplete="off"
                      placeholder="Work"
                      value={account}
                      onChange={(event) => setAccount(event.target.value)}
                    />
                  )}
                </FormField>
              </FormPart>
            ) : null}
            {ownClient ? (
              <FormPart>
                <FormField
                  label="Return address to enter there"
                  aside={page ? <FormLink href={page}>Get a client</FormLink> : undefined}
                >
                  <CopyText text={`${location.origin}/sign-in/callback`} />
                </FormField>
                <FormField
                  label="Client ID"
                  help={another ? "Leave empty to use the client you entered before." : undefined}
                  missing={!another && !client.id.trim() && "Paste the client ID you got there."}
                >
                  {(control) => (
                    <Input
                      {...control}
                      autoComplete="off"
                      spellCheck={false}
                      value={client.id}
                      onChange={(event) => setClient({ ...client, id: event.target.value })}
                    />
                  )}
                </FormField>
                <FormField label="Client secret" help={SECRET_NOTE}>
                  {(control) => (
                    <SecretInput
                      {...control}
                      value={client.secret}
                      onValueChange={(secret) => setClient({ ...client, secret })}
                    />
                  )}
                </FormField>
              </FormPart>
            ) : null}
            <FormPart>
              {read ? (
                <p className="text-body-sm text-ink-secondary">
                  {read.title}: {read.count} {read.count === 1 ? "tool" : "tools"} found.
                </p>
              ) : null}
              {kind === "program" ? (
                <FormField
                  label="Program"
                  help={
                    programs.data?.problem ??
                    `Listed in programs.json in ${programs.data?.folder ?? "your RightThere folder"}. It has the same form as other apps' MCP files, with “mcpServers”.`
                  }
                  missing={
                    !target &&
                    (names.length ? "Choose a program." : "List a program in that file first.")
                  }
                >
                  {(control) => (
                    <FormSelect
                      {...control}
                      disabled={names.length === 0}
                      value={target || null}
                      placeholder={names.length ? "Choose a program" : "None is listed yet"}
                      options={names.map((value) => ({ value, label: value }))}
                      onValueChange={(next) => {
                        setTarget(next);
                        setName(toName(next));
                      }}
                    />
                  )}
                </FormField>
              ) : preset ? null : (
                <FormField
                  label="Address"
                  missing={!target.trim() && "Enter the web address of the server."}
                  problem={addressProblem(target, "https://example.com/mcp")}
                >
                  {(control) => (
                    <Input
                      {...control}
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://example.com/mcp"
                      value={target}
                      onChange={(event) => setTarget(event.target.value)}
                    />
                  )}
                </FormField>
              )}
              {kind !== "program" && (!preset || preset.access === "key") ? (
                <FormField
                  label={preset ? "Token" : "Key"}
                  optional={!preset}
                  aside={page ? <FormLink href={page}>Get a token</FormLink> : undefined}
                  help={SECRET_NOTE}
                  missing={preset !== undefined && !key.trim() && "Paste the token here."}
                >
                  {(control) => <SecretInput {...control} value={key} onValueChange={setKey} />}
                </FormField>
              ) : null}
              {another ? null : (
                <FormField
                  label="Name"
                  help="Short, for your list. Small letters and digits."
                  missing={!name && "Give it a short name."}
                  problem={!/^[a-z]/.test(name) && "Start the name with a letter."}
                >
                  {(control) => (
                    <Input
                      {...control}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={20}
                      placeholder="my_tools"
                      value={name}
                      onChange={(event) =>
                        setName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))
                      }
                    />
                  )}
                </FormField>
              )}
            </FormPart>
          </>
        )}
      </Form>
    </Subpage>
  );
}

/** Where the owner gets what a service asks for. */
const ACCESS_PAGES: Record<string, string> = {
  gmail:
    "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp&clientType=web&isAgent=true",
  calendar:
    "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp&clientType=web&isAgent=true",
  drive:
    "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp&clientType=web&isAgent=true",
  github: "https://github.com/settings/personal-access-tokens",
  slack: "https://api.slack.com/apps",
};

const RULES = [
  { value: "ask", label: "Ask me" },
  { value: "allow", label: "Allow" },
  { value: "off", label: "Off" },
] as const;

/** Nothing to set up: a bot asks each time, so no list of this computer's programs is kept. */
function Programs() {
  return (
    <p className="px-4 text-body-sm text-ink-secondary">
      A bot asks you every time it wants to look at or use an open program. Browsers, terminals,
      password managers and system settings are never offered.
    </p>
  );
}

function SourcePage({ source, onBack }: { source: ToolSource; onBack: () => void }) {
  const bots = useBots();
  const [key, setKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const refresh = useSave(() => api.tools.refresh({ id: source.id }));
  const signIn = useSave(
    () => api.tools.signIn({ id: source.id, origin: location.origin }),
    ({ url }) => {
      setPage(url);
      if (!url) refresh.mutate(undefined);
    },
  );
  const saveKey = useSave(
    () => api.tools.setKey({ id: source.id, key: key ?? "" }),
    () => setKey(null),
  );
  const setRule = useSave((next: { tool: string; rule: "ask" | "allow" | "off" }) =>
    api.tools.setRule({ id: source.id, ...next }),
  );
  const setBot = useSave((next: { botId: string; on: boolean }) =>
    api.tools.setBot({ id: source.id, ...next }),
  );
  const remove = useSave(() => api.tools.remove({ id: source.id }), onBack);
  const allowReading = useSave(() => api.tools.allowReading({ id: source.id }));
  const app = appOf(source);
  const viaClaude = source.kind === "claude";
  // A service may leave open what some of its tools do. Those keep asking, so one allowed is enough.
  const asksToRead = viaClaude
    ? source.tools.some(({ changes, rule }) => !changes && rule === "ask")
    : !source.tools.some(({ rule }) => rule === "allow");
  const problem =
    allowReading.error ??
    signIn.error ??
    refresh.error ??
    saveKey.error ??
    setRule.error ??
    setBot.error ??
    null;
  return (
    <Subpage
      title={sourceLabel(source)}
      description={
        (source.kind === "builtin" && BUILTIN[source.target]?.about) || app?.about || source.target
      }
      leading={<SourceLogo source={source} />}
      busy={remove.isPending}
      onBack={onBack}
    >
      {problem ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          {errorText(problem, "That did not work.")}
        </p>
      ) : null}
      {source.target === "apps" && source.kind === "builtin" ? <Programs /> : null}
      <SettingsGroup>
        {source.target === "browser" && source.kind === "builtin"
          ? bots.data?.map((bot) => (
              <SettingsRow
                key={bot.id}
                label={`${bot.name}'s browser`}
                description="Sign in to sites there, so that the bot can use them."
                control={
                  <Button variant="secondary" size="sm" onClick={() => showBrowser(bot.id)}>
                    Open
                  </Button>
                }
              />
            ))
          : null}
        {source.kind === "mcp" ? (
          <SettingsRow
            label={source.access === "signed_in" ? "Signed in" : "Sign-in"}
            description={
              page
                ? "Finish there, then come back. The tools appear here."
                : "In your browser. RightThere never sees your password."
            }
            control={
              page ? (
                <a
                  href={page}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-ink px-3 py-1 text-body-sm font-medium text-app outline-none hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  Open {new URL(page).host}
                </a>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={signIn.isPending}
                  onClick={() => signIn.mutate(undefined)}
                >
                  {source.access === "signed_in" ? "Sign in again" : "Sign in"}
                </Button>
              )
            }
          />
        ) : null}
        {viaClaude ? (
          <SettingsRow
            label="Connected through your Claude account"
            description="Claude keeps the sign-in. RightThere never sees it."
            control={<FormLink href="https://claude.ai/customize/connectors">Open Claude</FormLink>}
          />
        ) : null}
        {app && source.tools.length > 0 && source.kind !== "builtin" ? (
          <SettingsRow
            label="Read without asking"
            description="Sending, changing and deleting still ask you every time."
            control={
              <Button
                variant="secondary"
                size="sm"
                disabled={!asksToRead || allowReading.isPending}
                onClick={() => allowReading.mutate(undefined)}
              >
                {asksToRead ? "Allow" : "Allowed"}
              </Button>
            }
          />
        ) : null}
        {source.kind === "program" ||
        source.kind === "builtin" ||
        viaClaude ||
        app?.access === "sign-in" ? null : (
          <SettingsRow
            label="Key"
            description={
              key !== null ? undefined : source.access === "key" ? "Saved, encrypted" : "None"
            }
            control={
              key === null ? (
                <Button variant="secondary" size="sm" onClick={() => setKey("")}>
                  {source.access === "key" ? "Replace" : "Add"}
                </Button>
              ) : null
            }
          >
            {key === null ? null : (
              <Form
                bare
                save={saveKey}
                className="mt-3 mb-1"
                onSubmit={() => saveKey.mutate(undefined)}
              >
                <FormField
                  label="New key"
                  help={SECRET_NOTE}
                  missing={!key.trim() && "Paste the key here."}
                >
                  {(control) => (
                    <div className="flex flex-wrap justify-end gap-2">
                      <div className="min-w-0 flex-1 basis-52">
                        <SecretInput {...control} value={key} onValueChange={setKey} />
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="lg"
                          disabled={saveKey.isPending}
                          onClick={() => setKey(null)}
                        >
                          Cancel
                        </Button>
                        <FormSubmit>Save</FormSubmit>
                      </div>
                    </div>
                  )}
                </FormField>
              </Form>
            )}
          </SettingsRow>
        )}
        <SettingsRow
          label="Tools"
          description={
            source.tools.length === 0
              ? "None read yet. Sign in or add a key, then check."
              : "A tool that changed since you allowed it asks again."
          }
          control={
            <Button
              variant="secondary"
              size="sm"
              disabled={refresh.isPending}
              onClick={() => refresh.mutate(undefined)}
            >
              {refresh.isPending ? "Checking…" : "Check again"}
            </Button>
          }
        />
      </SettingsGroup>
      <SettingsGroup title="Bots that may use it">
        {bots.data?.map((bot) => (
          <SettingsSwitchRow
            key={bot.id}
            label={
              <span className="flex items-center gap-2">
                <BotAvatar look={readLook(bot.avatar, bot.id)} size={26} />
                {bot.name}
              </span>
            }
            checked={source.botIds.includes(bot.id)}
            disabled={setBot.isPending}
            onCheckedChange={(on) => setBot.mutate({ botId: bot.id, on })}
          />
        ))}
      </SettingsGroup>
      {source.tools.length > 0 ? (
        <ToolRules
          app={source.name}
          tools={source.tools}
          onRule={(tool, rule) => setRule.mutate({ tool, rule })}
        />
      ) : null}
      {source.kind === "builtin" ? null : (
        <ConfirmInline
          asking={removing}
          question={`Remove ${sourceLabel(source)}?`}
          description="Your bots lose it. A key or sign-in kept here is deleted."
          confirmLabel="Remove"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setRemoving(false)}
          onConfirm={() => remove.mutate(undefined)}
        >
          <Button variant="destructive-secondary" onClick={() => setRemoving(true)}>
            Remove {sourceLabel(source)}
          </Button>
        </ConfirmInline>
      )}
    </Subpage>
  );
}

/** In a bot's own panel: which of the connected tools it may use. */
export function BotTools({ botId, onManage }: { botId: string; onManage: () => void }) {
  const sources = useTools();
  const setBot = useSave((next: { id: string; on: boolean }) =>
    api.tools.setBot({ ...next, botId }),
  );
  return (
    <SettingsGroup title="Tools">
      {sources.data?.map((source) => (
        <SettingsSwitchRow
          key={source.id}
          label={sourceLabel(source)}
          checked={source.botIds.includes(botId)}
          disabled={setBot.isPending}
          onCheckedChange={(on) => setBot.mutate({ id: source.id, on })}
        />
      ))}
      <button
        type="button"
        onClick={onManage}
        className="flex min-h-[46px] w-full items-center gap-2.5 rounded-b-xl px-4 text-start text-body outline-none first:rounded-t-xl hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <Plus aria-hidden="true" className="size-4 text-ink-secondary" />
        Connect apps
        <ChevronRight aria-hidden="true" className="ms-auto size-4 text-ink-tertiary" />
      </button>
    </SettingsGroup>
  );
}

type ToolItem = NonNullable<ReturnType<typeof useTools>["data"]>[number]["tools"][number];

/** Reading and changing apart, because that is the difference that matters. A long list has a search. */
function ToolRules({
  app,
  tools,
  onRule,
}: {
  app: string;
  tools: ToolItem[];
  onRule: (tool: string, rule: ToolItem["rule"]) => void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const found = tools.filter(({ name, description }) =>
    `${readable(name)} ${description}`.toLowerCase().includes(wanted),
  );
  return (
    <>
      {tools.length > LONG_LIST ? (
        <SearchField
          label="Search its tools"
          hint={`Search ${tools.length} tools`}
          value={search}
          onChange={setSearch}
        />
      ) : null}
      {[
        { title: "Looking and other steps", list: found.filter(({ changes }) => !changes) },
        { title: "What it can change", list: found.filter(({ changes }) => changes) },
      ].map(({ title, list }) =>
        list.length > 0 ? (
          <SettingsGroup key={title} title={title}>
            {title === "What it can change" ? (
              <p className="px-4 py-2.5 text-body-sm text-ink-secondary">
                These always ask you first.
              </p>
            ) : null}
            {list.map((tool) => (
              <SettingsRow
                key={tool.name}
                label={toolTitle(tool.name, app)}
                description={<About text={tool.description} />}
                control={
                  <OptionSelect
                    aria-label={`Rule for ${readable(tool.name)}`}
                    className="w-28"
                    size="sm"
                    value={tool.rule}
                    options={RULES.filter(
                      ({ value }) => value !== "allow" || (!tool.changes && app !== "apps"),
                    )}
                    onValueChange={(rule) => onRule(tool.name, rule)}
                  />
                }
              />
            ))}
          </SettingsGroup>
        ) : null,
      )}
      {found.length === 0 ? (
        <p className="px-4 text-body-sm text-ink-secondary">No tool matches.</p>
      ) : null}
    </>
  );
}

const LONG_LIST = 12;
/** Characters of an explanation that are always shown. */
const SHORT = 200;

/** `clickup_create_task` reads "Create task": the page already says whose tool it is. */
function toolTitle(name: string, app: string): string {
  const [first = "", ...rest] = readable(name).split(" ");
  const said = rest.length > 0 && readable(app).startsWith(first) ? rest.join(" ") : readable(name);
  return said.replace(/^./, (letter) => letter.toUpperCase());
}

function SearchField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex h-9 items-center gap-2.5 rounded-full bg-ink/[0.06] px-3.5 focus-within:outline-2 focus-within:outline-focus">
      <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
      <input
        type="search"
        aria-label={label}
        placeholder={hint}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-ink-secondary"
      />
    </label>
  );
}

/** Services describe their tools to a model, often at length. The rest is one press away. */
function About({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const { first, rest } = forPeople(text);
  if (!first) return null;
  return (
    <>
      {first}
      {rest ? (
        <>
          {open ? <span className="mt-1.5 block whitespace-pre-line">{rest}</span> : " "}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="rounded text-ink underline decoration-ink/30 underline-offset-2 outline-none hover:decoration-ink focus-visible:outline-2 focus-visible:outline-focus"
          >
            {open ? "Less" : "More"}
          </button>
        </>
      ) : null}
    </>
  );
}

function forPeople(description: string): { first: string; rest: string } {
  const text = description
    .replace(/<\/?[a-z_]+>|[`*#]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // As many whole sentences of the first paragraph as two or three lines hold, and at least one.
  const [paragraph = ""] = text.split(/\n\s*\n/);
  const ends = [...paragraph.matchAll(/[.!?](?=\s|$)/g)].map(({ index }) => index + 1);
  const cut = ends.findLast((end) => end <= SHORT) ?? ends[0] ?? paragraph.length;
  const first = text
    .slice(0, cut)
    .trim()
    .replace(/^(call|use) this (tool )?to /i, "")
    .replace(/^./, (letter) => letter.toUpperCase());
  return { first, rest: text.slice(cut).trim() };
}

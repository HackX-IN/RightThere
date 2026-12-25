// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.

import { useQuery } from "@tanstack/react-query";
import {
  AppWindow,
  Blocks,
  CalendarClock,
  ChevronRight,
  Code2,
  Globe,
  type LucideIcon,
  MousePointerClick,
  Plus,
  SquareTerminal,
  Video,
} from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { readable } from "../chat/actions.tsx";
import { api, errorText, type ToolSource, useBots, useSave, useTools } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { SettingsGroup, SettingsListRow, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { FormActions, FormCard, Subpage } from "./subpage.tsx";

interface Preset {
  id: string;
  name: string;
  about: string;
  address: string;
  /** How the service lets RightThere in. `client` needs an app that the owner registers there. */
  access: "sign-in" | "key" | "client";
  help?: string;
}

const PRESETS: Preset[] = [
  {
    id: "gmail",
    name: "Gmail",
    about: "Read, search and draft emails",
    address: "https://gmailmcp.googleapis.com/mcp/v1",
    access: "client",
    help: "Google asks every self-run app to have its own client. Create one of the type “Web application” in the Google Cloud console, under APIs & Services, Credentials.",
  },
  {
    id: "calendar",
    name: "Google Calendar",
    about: "See and plan events",
    address: "https://calendarmcp.googleapis.com/mcp/v1",
    access: "client",
    help: "Google asks every self-run app to have its own client. Create one of the type “Web application” in the Google Cloud console, under APIs & Services, Credentials.",
  },
  {
    id: "notion",
    name: "Notion",
    about: "Pages and databases",
    address: "https://mcp.notion.com/mcp",
    access: "sign-in",
  },
  {
    id: "linear",
    name: "Linear",
    about: "Issues and projects",
    address: "https://mcp.linear.app/mcp",
    access: "sign-in",
  },
  {
    id: "github",
    name: "GitHub",
    about: "Repositories, issues and pull requests",
    address: "https://api.githubcopilot.com/mcp/",
    access: "key",
    help: "A personal access token from GitHub, Settings, Developer settings. Give it only the repositories your bots need.",
  },
  {
    id: "slack",
    name: "Slack",
    about: "Channels and messages",
    address: "https://mcp.slack.com/mcp",
    access: "client",
    help: "Create an app for your workspace at api.slack.com/apps and use its client.",
  },
];

type Adding = Preset | "mcp" | "openapi" | "program" | null;

const KIND_ICON = { mcp: Globe, openapi: Code2, program: SquareTerminal, builtin: Blocks } as const;
/** Our own parts, by the name they have on the server. */
const BUILTIN: Record<string, { label: string; about: string; icon: LucideIcon }> = {
  browser: {
    label: "Browser",
    about: "Each bot has a browser window of its own. You can watch, take over and sign in there.",
    icon: AppWindow,
  },
  apps: {
    label: "Programs",
    about: "Reads and uses the programs you choose on this computer. Every click asks you first.",
    icon: MousePointerClick,
  },
  code: {
    label: "Code runner",
    about: "Python and JavaScript without network, files or access to this computer.",
    icon: SquareTerminal,
  },
  schedules: {
    label: "Schedules",
    about: "Lets a bot plan its own work when you ask for it.",
    icon: CalendarClock,
  },
  meetings: {
    label: "Meetings",
    about: "Lets a bot plan to join a meeting when you ask for it, and read the notes later.",
    icon: Video,
  },
};
export const sourceLabel = ({ kind, name, target }: ToolSource) =>
  (kind === "builtin" && BUILTIN[target]?.label) ||
  PRESETS.find(({ id, address }) => id === name && address === target)?.name ||
  name;

function SourceLogo({ source, className }: { source: ToolSource; className?: string }) {
  return (
    <AppLogo
      id={PRESETS.find(({ address }) => address === source.target)?.id}
      fallback={
        (source.kind === "builtin" && BUILTIN[source.target]?.icon) || KIND_ICON[source.kind]
      }
      className={className ?? ""}
    />
  );
}

export function ToolSettings() {
  const sources = useTools();
  const [adding, setAdding] = useState<Adding>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = sources.data?.find(({ id }) => id === openId);
  const free = PRESETS.filter(
    ({ address }) => !sources.data?.some(({ target }) => target === address),
  );
  const own = [
    { kind: "mcp", icon: Globe, label: "MCP server", about: "By its web address" },
    { kind: "openapi", icon: Code2, label: "Web API", about: "From an OpenAPI description" },
    { kind: "program", icon: SquareTerminal, label: "Program", about: "On this computer" },
  ] as const;
  return (
    <>
      <SettingsGroup title="Connected">
        {sources.data?.map((source) => {
          const count = source.tools.filter(({ rule }) => rule !== "off").length;
          return (
            <SettingsListRow
              key={source.id}
              leading={
                <SourceLogo source={source} className="size-8 rounded-lg [&_svg]:size-[18px]" />
              }
              label={sourceLabel(source)}
              onClick={() => setOpenId(source.id)}
            >
              <span className="text-body-sm text-ink-secondary">
                {source.tools.length === 0
                  ? "Needs you"
                  : `${count} ${count === 1 ? "tool" : "tools"}`}
              </span>
            </SettingsListRow>
          );
        })}
        {sources.data?.length ? null : (
          <SettingsRow
            label={
              <span className="text-ink-secondary">
                {sources.isError ? "Could not load your tools." : "Nothing connected yet"}
              </span>
            }
          />
        )}
      </SettingsGroup>
      {free.length > 0 ? (
        <Tiles title="Apps">
          {free.map((preset) => (
            <Tile
              key={preset.id}
              logo={preset.id}
              name={preset.name}
              about={preset.about}
              onAdd={() => setAdding(preset)}
            />
          ))}
        </Tiles>
      ) : null}
      <Tiles title="Your own">
        {own.map(({ kind, icon, label, about }) => (
          <Tile key={kind} icon={icon} name={label} about={about} onAdd={() => setAdding(kind)} />
        ))}
      </Tiles>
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
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Tile({
  logo,
  icon,
  name,
  about,
  onAdd,
}: {
  logo?: string;
  icon?: LucideIcon;
  name: string;
  about: string;
  onAdd: () => void;
}) {
  return (
    <div className="settings-card flex items-center gap-3 rounded-xl bg-menu px-3.5 py-3">
      <AppLogo id={logo} {...(icon && { fallback: icon })} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium">{name}</span>
        <span className="block text-body-sm text-pretty text-ink-secondary">{about}</span>
      </span>
      <Button variant="secondary" size="sm" aria-label={`Connect ${name}`} onClick={onAdd}>
        Connect
      </Button>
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
  const ids = {
    name: useId(),
    target: useId(),
    key: useId(),
    client: useId(),
    secret: useId(),
    text: useId(),
  };
  const preset = typeof what === "object" ? what : undefined;
  const kind = typeof what === "object" ? "mcp" : what;
  const bots = useBots();
  const programs = useQuery({
    queryKey: ["programs"],
    queryFn: () => api.tools.programs(),
    enabled: kind === "program",
    staleTime: 0,
  });
  const [name, setName] = useState(preset ? toName(preset.name) : "");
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
      name,
      kind,
      target,
      ...(read && { description: read.description }),
      ...(key.trim() && { key: key.trim() }),
      ...(client.id.trim() && { client: { id: client.id.trim(), secret: client.secret.trim() } }),
    });
    // Its own page tells the owner when it still needs a sign-in.
    await api.tools.refresh({ id }).catch(() => undefined);
    if (bots.data?.length === 1 && bots.data[0]) {
      await api.tools.setBot({ id, botId: bots.data[0].id, on: true });
    }
    return id;
  }, onAdded);
  const title = preset
    ? `Connect ${preset.name}`
    : { mcp: "Add an MCP server", openapi: "Add a web API", program: "Add a program" }[kind];
  const first = kind === "openapi" && !read;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (first) load.mutate(undefined);
    else add.mutate(undefined);
  };
  const problem = add.error ?? load.error;
  const busy = add.isPending || load.isPending;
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
      <form className="space-y-4" onSubmit={submit}>
        <FormCard>
          {first ? (
            <Field>
              <FieldLabel htmlFor={ids.text}>Address or text of the description</FieldLabel>
              <Textarea
                id={ids.text}
                autoFocus
                className="max-h-60 min-h-24 resize-none"
                placeholder="https://api.example.com/openapi.json"
                value={spec}
                onChange={(event) => setSpec(event.target.value)}
              />
            </Field>
          ) : (
            <>
              {read ? (
                <p className="text-body-sm text-ink-secondary">
                  {read.title}: {read.count} {read.count === 1 ? "tool" : "tools"} found.
                </p>
              ) : null}
              {kind === "program" ? (
                <Field>
                  <FieldLabel htmlFor={ids.target}>Program</FieldLabel>
                  {programs.data?.names.length ? (
                    <OptionSelect
                      id={ids.target}
                      value={target || null}
                      placeholder="Choose a program"
                      options={programs.data.names.map((value) => ({ value, label: value }))}
                      onValueChange={(next) => {
                        setTarget(next);
                        setName(toName(next));
                      }}
                    />
                  ) : null}
                  <FieldDescription>
                    {programs.data?.problem ??
                      `Listed in programs.json in ${programs.data?.folder ?? "your RightThere folder"}. It has the same form as other apps' MCP files, with “mcpServers”.`}
                  </FieldDescription>
                </Field>
              ) : preset ? null : (
                <Field>
                  <FieldLabel htmlFor={ids.target}>Address</FieldLabel>
                  <Input
                    id={ids.target}
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="https://"
                    value={target}
                    onChange={(event) => setTarget(event.target.value)}
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor={ids.name}>Name</FieldLabel>
                <Input
                  id={ids.name}
                  autoComplete="off"
                  maxLength={20}
                  value={name}
                  onChange={(event) =>
                    setName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))
                  }
                />
              </Field>
              {preset?.access === "client" ? (
                <>
                  <Field>
                    <FieldLabel>Return address to enter there</FieldLabel>
                    <code className="rounded-lg bg-ink/[0.045] px-2.5 py-1.5 font-mono text-label select-all wrap-anywhere">
                      {location.origin}/sign-in/callback
                    </code>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={ids.client}>Client ID</FieldLabel>
                    <Input
                      id={ids.client}
                      autoComplete="off"
                      spellCheck={false}
                      value={client.id}
                      onChange={(event) => setClient({ ...client, id: event.target.value })}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={ids.secret}>Client secret</FieldLabel>
                    <Input
                      id={ids.secret}
                      type="password"
                      autoComplete="off"
                      value={client.secret}
                      onChange={(event) => setClient({ ...client, secret: event.target.value })}
                    />
                  </Field>
                </>
              ) : null}
              {kind !== "program" && (!preset || preset.access === "key") ? (
                <Field>
                  <FieldLabel htmlFor={ids.key}>{preset ? "Token" : "Key (optional)"}</FieldLabel>
                  <Input
                    id={ids.key}
                    type="password"
                    autoComplete="off"
                    value={key}
                    onChange={(event) => setKey(event.target.value)}
                  />
                  <FieldDescription>Stored encrypted and never shown again.</FieldDescription>
                </Field>
              ) : null}
            </>
          )}
          {problem ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(problem, "Could not add it. The name may be taken.")}
            </p>
          ) : null}
        </FormCard>
        <FormActions>
          <Button
            type="submit"
            disabled={
              busy ||
              (first ? !spec.trim() : !name || !target.trim()) ||
              (preset?.access === "client" && !client.id.trim()) ||
              (preset?.access === "key" && !key.trim())
            }
          >
            {first ? "Read it" : busy ? "Connecting…" : "Connect"}
          </Button>
        </FormActions>
      </form>
    </Subpage>
  );
}

const RULES = [
  { value: "ask", label: "Ask me" },
  { value: "allow", label: "Allow" },
  { value: "off", label: "Off" },
] as const;

/** The programs that bots may use: those chosen before, and those that are open now. */
function Programs() {
  const programs = useQuery({
    queryKey: ["open-programs"],
    queryFn: ({ signal }) => api.apps.list(undefined, { signal }),
    retry: false,
  });
  const allow = useSave(
    (next: { path: string; on: boolean }) => api.apps.allow(next),
    () => programs.refetch(),
  );
  const problem = allow.error ?? programs.error;
  return (
    <section className="space-y-3">
      <SettingsGroup
        title="Programs that bots may use"
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={programs.isFetching}
            onClick={() => programs.refetch()}
          >
            {programs.isFetching ? "Looking…" : "Look again"}
          </Button>
        }
      >
        {programs.data?.map(({ path, name, on }) => (
          <SettingsSwitchRow
            key={path}
            label={name.charAt(0).toUpperCase() + name.slice(1)}
            description={<span className="wrap-anywhere">{path}</span>}
            checked={on}
            disabled={allow.isPending}
            onCheckedChange={(next) => allow.mutate({ path, on: next })}
          />
        ))}
        {programs.data?.length ? null : (
          <SettingsRow
            label={
              <span className="text-ink-secondary">
                {programs.isPending ? "Looking for open programs…" : "None is open"}
              </span>
            }
          />
        )}
      </SettingsGroup>
      {problem ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          {errorText(problem, "RightThere could not look at the open programs.")}
        </p>
      ) : null}
      <p className="px-4 text-body-sm text-ink-secondary">
        Open a program to see it here. Browsers, terminals, password managers and system settings
        are never offered.
      </p>
    </section>
  );
}

function SourcePage({ source, onBack }: { source: ToolSource; onBack: () => void }) {
  const bots = useBots();
  const keyId = useId();
  const [key, setKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const show = useSave((id: string) => api.browser.show({ id }));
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
  const problem =
    show.error ??
    signIn.error ??
    refresh.error ??
    saveKey.error ??
    setRule.error ??
    setBot.error ??
    null;
  return (
    <Subpage
      title={sourceLabel(source)}
      description={(source.kind === "builtin" && BUILTIN[source.target]?.about) || source.target}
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
                label={`${bot.name}'s window`}
                description="Sign in to sites there, so that the bot can use them."
                control={
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={show.isPending}
                    onClick={() => show.mutate(bot.id)}
                  >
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
        {source.kind === "program" || source.kind === "builtin" ? null : (
          <SettingsRow
            label="Key"
            description={source.access === "key" ? "Saved, encrypted" : "None"}
            control={
              key === null ? (
                <Button variant="secondary" size="sm" onClick={() => setKey("")}>
                  {source.access === "key" ? "Replace" : "Add"}
                </Button>
              ) : null
            }
          >
            {key === null ? null : (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveKey.mutate(undefined);
                }}
              >
                <Input
                  id={keyId}
                  type="password"
                  aria-label="Key"
                  autoFocus
                  autoComplete="off"
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                />
                <Button type="submit" disabled={!key.trim() || saveKey.isPending}>
                  Save
                </Button>
              </form>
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
        <SettingsGroup title="What each tool may do">
          {source.tools.map((tool) => (
            <SettingsRow
              key={tool.name}
              label={readable(tool.name)}
              description={
                <span className="line-clamp-2">
                  {tool.changes ? "Changes things, so it always asks. " : ""}
                  {tool.description}
                </span>
              }
              control={
                <OptionSelect
                  aria-label={`Rule for ${readable(tool.name)}`}
                  className="w-28"
                  size="sm"
                  value={tool.rule}
                  options={RULES.filter(({ value }) => value !== "allow" || !tool.changes)}
                  onValueChange={(rule) => setRule.mutate({ tool: tool.name, rule })}
                />
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {source.kind === "builtin" ? null : (
        <ConfirmInline
          asking={removing}
          question={`Remove ${source.name}?`}
          description="Your bots lose it, and its key or sign-in is deleted here."
          confirmLabel="Remove"
          className="px-4"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setRemoving(false)}
          onConfirm={() => remove.mutate(undefined)}
        >
          <Button
            variant="destructive-secondary"
            className="mx-4"
            onClick={() => setRemoving(true)}
          >
            Remove {source.name}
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

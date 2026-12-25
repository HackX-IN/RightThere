// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Code2, Globe, type LucideIcon, Plus, SquareTerminal } from "lucide-react";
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
import { SettingsGroup, SettingsListRow, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import {
  BUILTIN,
  KIND_ICON,
  PRESETS,
  type Preset,
  SourceLogo,
  sourceLabel,
} from "./source-look.tsx";
import { Subpage } from "./subpage.tsx";

type Adding = Preset | "mcp" | "openapi" | "program" | null;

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
            {preset?.access === "client" ? (
              <FormPart>
                <FormField
                  label="Return address to enter there"
                  aside={page ? <FormLink href={page}>Get a client</FormLink> : undefined}
                >
                  <CopyText text={`${location.origin}/sign-in/callback`} />
                </FormField>
                <FormField
                  label="Client ID"
                  missing={!client.id.trim() && "Paste the client ID you got there."}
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
            </FormPart>
          </>
        )}
      </Form>
    </Subpage>
  );
}

/** Where the owner gets what a service asks for. */
const ACCESS_PAGES: Record<string, string> = {
  gmail: "https://console.cloud.google.com/apis/credentials",
  calendar: "https://console.cloud.google.com/apis/credentials",
  github: "https://github.com/settings/personal-access-tokens",
  slack: "https://api.slack.com/apps",
};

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
  const problem =
    signIn.error ?? refresh.error ?? saveKey.error ?? setRule.error ?? setBot.error ?? null;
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
        {source.kind === "program" || source.kind === "builtin" ? null : (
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

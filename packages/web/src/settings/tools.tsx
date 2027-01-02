// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.

import { COMPOSIO, isComposio } from "@rightthere/server/app-catalog";
import { ruleLine } from "@rightthere/server/plain-words";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Code2, Globe, Plus, Search, SquareTerminal, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { readable } from "../chat/actions.tsx";
import {
  api,
  type Bot,
  errorText,
  type ToolSource,
  useBots,
  useConnectedModels,
  useSave,
  useTools,
} from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import {
  addressProblem,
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
import { ComposioApps, ComposioWelcome } from "./composio.tsx";
import { useConnect, useWatch, WAITING_TEXT } from "./connect.ts";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";
import { BUILTIN, KIND_ICON, SourceLogo, sourceLabel } from "./source-look.tsx";
import { Subpage } from "./subpage.tsx";

type Adding = "mcp" | "openapi" | "program" | null;

const OWN = [
  { kind: "mcp", icon: Globe, label: "MCP server", about: "Any service with an MCP address" },
  { kind: "openapi", icon: Code2, label: "Web API", about: "From an OpenAPI description" },
  { kind: "program", icon: SquareTerminal, label: "Program", about: "On this computer" },
] as const;

export function ToolSettings() {
  const sources = useTools();
  const [adding, setAdding] = useState<Adding>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [guide, setGuide] = useState<{ go: () => void } | null>(null);
  const [words, setWords] = useState("");
  const open = sources.data?.find(({ id }) => id === openId);
  const query = words.trim().toLowerCase();
  const fits = (...texts: string[]) => texts.join(" ").toLowerCase().includes(query);
  const composio = (sources.data ?? []).find((one) => isComposio(one) && one.tools.length > 0);
  const parts = (sources.data ?? []).filter(
    (source) =>
      source.kind === "builtin" && fits(sourceLabel(source), BUILTIN[source.target]?.about ?? ""),
  );
  const mine = (sources.data ?? []).filter(
    (source) => source.kind !== "builtin" && !isComposio(source) && fits(source.name),
  );
  const own = OWN.filter(({ label, about }) => fits(label, about));
  return (
    <>
      <div className="space-y-3">
        <SearchField label="Search connectors" hint="Search" value={words} onChange={setWords} />
      </div>
      {sources.isError ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          Could not load your connectors.
        </p>
      ) : null}
      {composio ? (
        <ComposioApps source={composio} words={query} onManage={() => setOpenId(composio.id)} />
      ) : sources.data ? (
        <Welcome onGuide={(go) => setGuide({ go })} />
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
      {parts.length + mine.length + own.length === 0 ? (
        <p className="px-4 py-6 text-center text-body-sm text-ink-secondary">
          Nothing fits “{words.trim()}”. Any service with an MCP address can be added under Your
          own.
        </p>
      ) : null}
      {query ? null : <OwnerRules />}
      {guide ? (
        <Subpage
          title={`Connect ${COMPOSIO.name}`}
          description={COMPOSIO.help}
          leading={<AppLogo id={COMPOSIO.id} />}
          onBack={() => setGuide(null)}
        >
          <ol className="list-decimal space-y-2 px-4 pl-9 text-body-sm">
            {COMPOSIO.steps.map((step) => (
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

function Welcome({ onGuide }: { onGuide: (go: () => void) => void }) {
  const { state, url, problem, start } = useConnect();
  return (
    <div className="space-y-2.5">
      <ComposioWelcome busy={state === "busy"} onConnect={() => onGuide(() => void start())} />
      {state === "waiting" && url ? (
        <p role="status" className="px-4 text-body-sm">
          {WAITING_TEXT} <FormLink href={url}>Open the page again</FormLink>
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          {problem}
        </p>
      ) : null}
    </div>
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
    <div className="settings-card flex min-h-[5.25rem] flex-col justify-center rounded-xl bg-menu p-4">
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
  const kind = what;
  const bots = useBots();
  const programs = useQuery({
    queryKey: ["programs"],
    queryFn: () => api.tools.programs(),
    enabled: kind === "program",
    staleTime: 0,
  });
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [key, setKey] = useState("");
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
    });
    // Its own page tells the owner when it still needs a sign-in.
    await api.tools.refresh({ id }).catch(() => undefined);
    if (bots.data?.length === 1 && bots.data[0]) {
      await api.tools.setBot({ id, botId: bots.data[0].id, on: true });
    }
    return id;
  }, onAdded);
  const title = { mcp: "Add an MCP server", openapi: "Add a web API", program: "Add a program" }[
    kind
  ];
  const first = kind === "openapi" && !read;
  const problem = add.error ?? load.error;
  const busy = add.isPending || load.isPending;
  const names = programs.data?.programs.map((one) => one.name) ?? [];
  const program = programs.data?.programs.find((one) => one.name === target);
  return (
    <Subpage
      title={title}
      description={
        {
          mcp: "It can read what your bots send it. Add only servers you trust.",
          openapi: "Each operation of the API becomes a tool.",
          program:
            "A program runs with your rights on this computer, so only a file here can allow one.",
        }[kind]
      }
      leading={<AppLogo fallback={KIND_ICON[kind]} />}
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
            ) : (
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
            {program ? (
              <div className="text-body-sm">
                <p className="text-ink-secondary">This runs on your computer:</p>
                <p className="mt-1 rounded-xl bg-ink/[0.04] p-3 font-mono text-label wrap-anywhere">
                  {program.command}
                </p>
                {program.unpinned ? (
                  <p role="alert" className="mt-1.5 text-danger">
                    It would download the newest {program.unpinned} each time. Write the version you
                    checked in programs.json, such as {program.unpinned}@1.2.3.
                  </p>
                ) : null}
              </div>
            ) : null}
            {kind !== "program" ? (
              <FormField label="Key" optional help={SECRET_NOTE}>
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
        )}
      </Form>
    </Subpage>
  );
}

/** Where the owner gets what a service asks for. */
const RULES = [
  { value: "ask", label: "Default" },
  { value: "allow", label: "Allow" },
  { value: "off", label: "Off" },
] as const;

/** Nothing to set up: what a bot may do there is judged step by step. */
function Programs() {
  return (
    <p className="px-4 text-body-sm text-ink-secondary">
      Name a program in the chat, and a bot on Auto opens and uses it, browsers and System Settings
      included. It asks you before it sends, deletes or pays there, and before each change in a
      terminal or an editor. Password managers and RightThere itself stay closed.
    </p>
  );
}

/** What the owner forbids one bot. It only adds to what no bot may use, so there is nothing to allow. */
function NeverUse() {
  const bots = useBots().data ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const bot = bots.find(({ id }) => id === chosen) ?? bots[0];
  const installed = useQuery({
    queryKey: ["installed-programs"],
    queryFn: () => api.tools.installed(),
    staleTime: 60_000,
    retry: false,
  });
  const save = useSave(
    (programs: Bot["never"]) => api.bots.setNever({ id: bot?.id ?? "", programs }),
    () => setName(""),
  );
  if (!bot) return null;
  const wanted = name.trim();
  const add = async () => {
    // Its id bars it under every name, so a list that is still on its way is waited for.
    const list = installed.data ?? (await installed.refetch()).data;
    const known = list?.find((one) => one.name.toLowerCase() === wanted.toLowerCase());
    if (wanted) save.mutate([...bot.never, known ?? { name: wanted }]);
  };
  return (
    <SettingsGroup
      title="Never use these programs"
      action={
        bots.length > 1 ? (
          <OptionSelect
            aria-label="Bot that may not use them"
            size="sm"
            className="w-36"
            value={bot.id}
            options={bots.map(({ id, name: label }) => ({ value: id, label }))}
            onValueChange={setChosen}
          />
        ) : null
      }
    >
      {bot.never.map((program) => (
        <SettingsRow
          key={program.name}
          label={<span dir="auto">{program.name}</span>}
          control={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Take ${program.name} off the list`}
              disabled={save.isPending}
              onClick={() => save.mutate(bot.never.filter((one) => one !== program))}
            >
              <X />
            </Button>
          }
        />
      ))}
      <form
        className="px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <div className="flex items-center gap-2">
          <Input
            aria-label="Program to add"
            placeholder="Name of a program"
            list="installed-programs"
            autoComplete="off"
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            aria-label="Add program"
            disabled={!wanted || save.isPending}
          >
            Add
          </Button>
        </div>
        <datalist id="installed-programs">
          {installed.data?.map((program) => (
            <option key={program.id} value={program.name} />
          ))}
        </datalist>
        <p className="mt-2 text-body-sm text-pretty text-ink-secondary">
          {bot.name} never sees or uses them, and you are not asked. Every program with this name in
          its own name counts.
        </p>
        {save.error ? (
          <p role="alert" className="mt-2 text-body-sm text-danger">
            {errorText(save.error, "Could not save the list.")}
          </p>
        ) : null}
      </form>
    </SettingsGroup>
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
  useWatch(page !== null && source.access !== "signed_in", "tools");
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
  const app = isComposio(source) ? COMPOSIO : undefined;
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
      {source.target === "apps" && source.kind === "builtin" ? (
        <>
          <Programs />
          <NeverUse />
        </>
      ) : null}
      {source.target === "screen" && source.kind === "builtin" ? <Sees /> : null}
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
            label={
              source.lapsed ? "Signed out" : source.access === "signed_in" ? "Signed in" : "Sign-in"
            }
            description={
              page
                ? "Finish there, then come back. The tools appear here."
                : source.lapsed
                  ? "It turned your bots away. Sign in again, or give it another key."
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
        {source.kind === "program" || source.kind === "builtin" || viaClaude || app ? null : (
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
                <BotAvatar look={readLook(bot)} size={26} />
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
                {app === "screen"
                  ? "These ask you first, or run in a window that you allowed for a task."
                  : "These always ask you first."}
              </p>
            ) : (
              <p className="px-4 py-2.5 text-body-sm text-ink-secondary">
                {app === "screen"
                  ? "These only look at the window that you allowed."
                  : "Searching, getting and listing run on their own, unless a bot is set to Always ask."}
              </p>
            )}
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
                      ({ value }) =>
                        value !== "allow" ||
                        (!tool.changes &&
                          app !== "screen" &&
                          (app !== "apps" || tool.name === "point")),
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

/** Limits in the owner's own words. They see what a sentence became before it counts. */
function OwnerRules() {
  const bots = useBots().data ?? [];
  const rules = useQuery({ queryKey: ["rules"], queryFn: () => api.rules.list() });
  const [text, setText] = useState("");
  const [botId, setBotId] = useState("");
  const wanted = { botId: botId || null, text: text.trim() };
  const draft = useSave(() => api.rules.draft(wanted));
  const clear = () => {
    draft.reset();
    setText("");
  };
  const add = useSave(
    () => (draft.data ? api.rules.add({ ...wanted, rule: draft.data }) : Promise.resolve()),
    clear,
  );
  const remove = useSave((id: string) => api.rules.remove({ id }));
  if (bots.length === 0) return null;
  const problem = draft.error ?? add.error ?? remove.error;
  const who = (id: string | null) => bots.find((bot) => bot.id === id)?.name ?? "Every bot";
  return (
    <SettingsGroup
      title="Your rules"
      action={
        <OptionSelect
          aria-label="Bot that a new rule is for"
          size="sm"
          className="w-36"
          value={botId}
          options={[
            { value: "", label: "Every bot" },
            ...bots.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          onValueChange={(next) => {
            setBotId(next);
            draft.reset();
          }}
        />
      }
    >
      {rules.data?.map((rule) => (
        <SettingsRow
          key={rule.id}
          label={<span dir="auto">{rule.text}</span>}
          description={`${who(rule.botId)}: ${ruleLine(rule.rule)}`}
          control={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove the rule ${rule.text}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate(rule.id)}
            >
              <X />
            </Button>
          }
        />
      ))}
      <form
        className="px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (wanted.text.length > 2) draft.mutate(undefined);
        }}
      >
        <div className="flex items-center gap-2">
          <Input
            aria-label="New rule"
            placeholder="Never email my landlord, rent@example.com"
            autoComplete="off"
            maxLength={300}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              draft.reset();
            }}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={wanted.text.length < 3 || draft.isPending}
          >
            {draft.isPending ? "Reading" : "Check"}
          </Button>
        </div>
        {draft.data ? (
          <div role="status" className="mt-3 rounded-xl bg-ink/[0.04] p-3 text-body-sm">
            <p>
              {who(wanted.botId)}: {ruleLine(draft.data)}.
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                type="button"
                size="sm"
                disabled={add.isPending}
                onClick={() => add.mutate(undefined)}
              >
                Save this rule
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={clear}>
                Discard
              </Button>
            </div>
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="mt-2 text-body-sm text-danger">
            {errorText(problem, "That did not work.")}
          </p>
        ) : null}
        <p className="mt-2 text-body-sm text-pretty text-ink-secondary">
          A rule can only forbid something or make a bot ask. It looks at what a tool is given, so
          name people by the address or name used there. On web pages it knows only the names of
          buttons and what is typed.
        </p>
      </form>
    </SettingsGroup>
  );
}

/** The bots whose model sees no pictures never get these tools, whatever the switch below says. */
function Sees() {
  const bots = useBots();
  const lists = useConnectedModels();
  const blind = (bots.data ?? []).filter(({ engine, model }) => {
    const models = lists.find((one) => one.engine === engine)?.data;
    const own = models?.find(({ id }) => id === model);
    return models && !(own?.accepts?.includes("image") && own.tools.fitsScreen);
  });
  return (
    <SettingsGroup>
      <p className="px-4 py-2.5 text-body-sm text-ink-secondary">
        Pictures of the window go to the model of the bot and are never saved. Browsers, terminals,
        settings, password managers and password boxes are never shown or used. Move the mouse to
        pause a bot, or press Esc twice to stop it.
      </p>
      {blind.length > 0 ? (
        <p className="px-4 py-2.5 text-body-sm text-ink-secondary">
          Not for {blind.map(({ name }) => name).join(", ")}: the model there cannot see pictures
          from tools, or makes too many mistakes with tools, as far as we know. Pick another model
          to use this.
        </p>
      ) : null}
    </SettingsGroup>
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

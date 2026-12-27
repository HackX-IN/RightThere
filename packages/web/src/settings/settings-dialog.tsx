// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Brain, FileLock2, KeyRound, Plus, Search, Trash2, XIcon } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useMemories, useSave } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Form, FormField, FormPart, SECRET_NOTE, SecretInput } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { About } from "./about.tsx";
import { ActivityLog } from "./activity.tsx";
import { Diagnostics } from "./diagnostics.tsx";
import { EngineRows } from "./engines.tsx";
import { General } from "./general.tsx";
import { MeetingSettings } from "./meetings.tsx";
import { ProjectSettings } from "./projects.tsx";
import {
  SETTINGS_CONTENT_WIDTH,
  SettingsCard,
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
import { ScheduleSettings } from "./schedules.tsx";
import { SECTIONS, SETTINGS_GROUPS, type SettingsSection } from "./sections.ts";
import { Shortcuts } from "./shortcuts.tsx";
import { Subpage, SubpageHost } from "./subpage.tsx";
import { TelegramSettings } from "./telegram.tsx";
import { ToolSettings } from "./tools.tsx";
import { TriggerSettings } from "./triggers.tsx";
import { Usage } from "./usage.tsx";
import { VoiceSettings } from "./voice.tsx";

interface PageProps {
  onSection: (section: SettingsSection) => void;
  /** Opens a chat. */
  onOpen: (threadId: string) => void;
  /** Shows a meeting that is going on. */
  onMeeting: (id: string) => void;
  /** Whose activity to show first. Empty for everyone's. */
  activityOf: string;
}

const CONTENT: Record<SettingsSection, (props: PageProps) => ReactNode> = {
  general: () => <General />,
  usage: () => <Usage />,
  shortcuts: () => <Shortcuts />,
  models: () => <EngineRows />,
  tools: () => <ToolSettings />,
  voice: ({ onSection }) => <VoiceSettings onModels={() => onSection("models")} />,
  meetings: ({ onSection, onOpen, onMeeting }) => (
    <MeetingSettings onVoice={() => onSection("voice")} onOpen={onOpen} onStage={onMeeting} />
  ),
  schedules: ({ onOpen }) => <ScheduleSettings onOpen={onOpen} />,
  triggers: ({ onOpen }) => <TriggerSettings onOpen={onOpen} />,
  projects: () => <ProjectSettings />,
  telegram: () => <TelegramSettings />,
  memory: () => <MemoryOverview />,
  vault: () => <VaultSettings />,
  backup: () => <Backup />,
  activity: ({ activityOf }) => <ActivityLog of={activityOf} />,
  diagnostics: () => <Diagnostics />,
  about: () => <About />,
};

/** On a phone the pages are a row that scrolls sideways. */
const showTab = (tab: HTMLElement | null) =>
  // While the dialog opens, its row has no width yet.
  void requestAnimationFrame(() => tab?.scrollIntoView({ block: "nearest", inline: "nearest" }));

export function SettingsDialog({
  section,
  onClose,
  ...pages
}: PageProps & { section: SettingsSection; onClose: () => void }) {
  const { label, description } = SECTIONS[section];
  const content = CONTENT[section];
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // A page of a page is drawn here by the section it belongs to. See `Subpage`.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const back = useRef<(() => void) | null>(null);
  const subpages = useMemo(() => ({ host, back }), [host]);
  return (
    <Dialog
      open
      onOpenChange={(open, { reason }) => {
        if (open) return;
        if (reason === "escape-key" && back.current) back.current();
        else onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Stays below the Mac's own window buttons, unless it fills the window.
        data-mac={desktop?.platform === "darwin" || undefined}
        className="data-mac:max-h-[calc(100%-5.5rem)] max-md:data-mac:max-h-full flex h-[min(760px,calc(100%-3rem))] w-[min(1040px,calc(100%-3rem))] max-w-none flex-col gap-0 overflow-hidden bg-app p-0 max-md:h-full max-md:w-full max-md:rounded-none sm:max-w-none md:flex-row"
      >
        <nav
          aria-label="Settings"
          // A narrow window on a Mac has the system's own buttons over the first row.
          data-mac={desktop?.platform === "darwin" || undefined}
          className="max-md:data-mac:pt-14 flex shrink-0 gap-0.5 overflow-x-auto border-edge bg-panel p-4 pe-20 max-md:scroll-ps-4 max-md:scroll-pe-20 max-md:bg-app max-md:[mask-image:linear-gradient(to_left,transparent_3.5rem,black_5rem)] md:p-3 md:w-[216px] md:flex-col md:overflow-y-auto md:border-e-[0.5px] md:pe-3"
        >
          <label className="mb-2 hidden h-9 shrink-0 items-center gap-2 rounded-full bg-ink/[0.06] ps-3 pe-2 text-body-sm md:flex">
            <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
            <input
              aria-label="Search settings"
              placeholder="Search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-placeholder"
            />
          </label>
          {SETTINGS_GROUPS.map(({ title, sections }) => {
            const shown = sections.filter((id) =>
              SECTIONS[id].label.toLowerCase().includes(needle),
            );
            return shown.length === 0 ? null : (
              <div key={title} className="contents">
                <h2 className="hidden shrink-0 px-2 pt-4 pb-1 text-label font-medium text-ink-tertiary md:block">
                  {title}
                </h2>
                {shown.map((id) => {
                  const { icon: Icon, label: name } = SECTIONS[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      ref={id === section ? showTab : undefined}
                      aria-current={id === section ? "page" : undefined}
                      onClick={() => {
                        if (id === section) back.current?.();
                        else pages.onSection(id);
                      }}
                      className={`flex h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-start text-body-sm whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-focus ${id === section ? "bg-menu-active font-medium" : "hover:bg-menu-hover active:bg-menu-active"}`}
                    >
                      <Icon className="size-4 shrink-0 text-ink-secondary" aria-hidden="true" />
                      {name}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] overscroll-contain px-4 pt-6 pb-12 md:ps-8 md:pe-16">
          <div ref={setHost} className={`peer/page mx-auto ${SETTINGS_CONTENT_WIDTH}`} />
          <div
            key={section}
            className={`mx-auto animate-page space-y-6 peer-[:not(:empty)]/page:hidden ${SETTINGS_CONTENT_WIDTH}`}
          >
            <header className="px-4">
              <DialogTitle className="text-heading3 font-semibold">{label}</DialogTitle>
              {description ? (
                <DialogDescription className="mt-1">{description}</DialogDescription>
              ) : null}
            </header>
            <SubpageHost value={subpages}>{content(pages)}</SubpageHost>
          </div>
        </div>
        <DialogClose
          aria-label="Close settings"
          render={<Button variant="round" size="icon" className="absolute end-4 top-4" />}
        >
          <XIcon />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function MemoryOverview() {
  const bots = useBots();
  const known = useQueries({
    queries: (bots.data ?? []).map(({ id }) => ({
      queryKey: ["memories", id],
      queryFn: () => api.memories.list({ botId: id }),
    })),
  });
  if (known.every(({ data }) => data?.length === 0)) {
    return (
      <SettingsCard>
        <EmptyState
          look={{ kind: "sprout", color: "#55c75c" }}
          icon={Brain}
          title="Nothing remembered yet"
        >
          Your bots save what matters as you talk. You can read, change and delete it here and next
          to each chat.
        </EmptyState>
      </SettingsCard>
    );
  }
  return (
    <>
      {bots.data?.map((bot) => (
        <BotMemories
          key={bot.id}
          id={bot.id}
          title={
            <span className="flex items-center gap-2">
              <BotAvatar look={readLook(bot.avatar, bot.id)} size={26} />
              <span className="min-w-0 break-words">{bot.name}</span>
            </span>
          }
        />
      ))}
    </>
  );
}

function BotMemories({ id, title }: { id: string; title: ReactNode }) {
  const memories = useMemories(id);
  const remove = useSave((memoryId: string) => api.memories.delete({ id: memoryId }));
  return (
    <SettingsGroup title={title}>
      {memories.data?.map((memory) => (
        <SettingsRow
          key={memory.id}
          label={memory.text}
          control={
            <Button
              variant="destructive-ghost"
              size="icon-sm"
              aria-label={`Forget: ${memory.text}`}
              disabled={remove.isPending}
              onClick={() => remove.mutate(memory.id)}
            >
              <Trash2 />
            </Button>
          }
        />
      ))}
      {memories.data?.length ? null : (
        <SettingsRow
          label={
            <span className="text-muted-foreground">
              {memories.isError ? "Could not load this." : "Nothing yet"}
            </span>
          }
        />
      )}
    </SettingsGroup>
  );
}

function VaultSettings() {
  const names = useQuery({ queryKey: ["secrets"], queryFn: () => api.secrets.names() });
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = useSave(
    (secret: string) => api.secrets.delete({ name: secret }),
    () => setDeleting(null),
  );
  const add = (
    <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" /> Add a key
    </Button>
  );
  return (
    <>
      {names.data?.length ? null : (
        <SettingsCard>
          <EmptyState
            look={{ kind: "robot", color: "#3d8bff" }}
            icon={KeyRound}
            title={names.isError ? "Could not load your keys" : "Your vault is empty"}
            action={add}
          >
            Keys you save here are encrypted on this computer. Bots use them without ever seeing
            them.
          </EmptyState>
        </SettingsCard>
      )}
      {names.data?.length ? (
        <SettingsGroup title="Saved keys" action={add}>
          {names.data?.map((secret) => (
            <ConfirmInline
              key={secret}
              asking={deleting === secret}
              question={`Delete ${secret}?`}
              description="Anything that uses this key stops working."
              confirmLabel="Delete key"
              className="px-4 py-2.5"
              busy={remove.isPending}
              failed={remove.isError}
              onCancel={() => setDeleting(null)}
              onConfirm={() => remove.mutate(secret)}
            >
              <SettingsRow
                icon={<KeyRound />}
                label={secret}
                description="Encrypted"
                control={
                  <Button
                    variant="destructive-ghost"
                    size="icon-sm"
                    aria-label={`Delete ${secret}`}
                    onClick={() => setDeleting(secret)}
                  >
                    <Trash2 />
                  </Button>
                }
              />
            </ConfirmInline>
          ))}
        </SettingsGroup>
      ) : null}
      {adding ? <KeyPage saved={names.data ?? []} onBack={() => setAdding(false)} /> : null}
    </>
  );
}

function KeyPage({ saved, onBack }: { saved: string[]; onBack: () => void }) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const save = useSave(() => api.secrets.set({ name, value }), onBack);
  return (
    <Subpage
      title="Add a key"
      description="Your bots use it by its name and never see the key itself."
      leading={<AppLogo fallback={KeyRound} />}
      busy={save.isPending}
      onBack={onBack}
    >
      <Form
        save={save}
        submit="Save key"
        problem={save.isError && errorText(save.error, "Could not save it. Try again.")}
        onSubmit={() => save.mutate(undefined)}
        onCancel={onBack}
      >
        <FormPart>
          <FormField
            label="Name"
            help={
              saved.includes(name)
                ? "This name is taken. Saving replaces its key."
                : "Small letters, digits, dots and dashes."
            }
            missing={!name && "Give the key a name."}
            problem={!/^[a-z]/.test(name) && "Start the name with a letter."}
          >
            {(control) => (
              <Input
                {...control}
                value={name}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                placeholder="weather.api-key"
                onChange={(event) =>
                  setName(event.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "-"))
                }
              />
            )}
          </FormField>
          <FormField label="Key" help={SECRET_NOTE} missing={!value && "Paste the key here."}>
            {(control) => (
              <SecretInput {...control} maxLength={10_000} value={value} onValueChange={setValue} />
            )}
          </FormField>
        </FormPart>
      </Form>
    </Subpage>
  );
}

const MIN_PASSPHRASE = 12;
const tooShort = ({ length }: string) =>
  `Too short: ${length} of at least ${MIN_PASSPHRASE} characters.`;

function Backup() {
  const [passphrase, setPassphrase] = useState("");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [filePassphrase, setFilePassphrase] = useState("");
  const [confirming, setConfirming] = useState(false);
  const create = useSave(
    () => api.backup.create({ passphrase, includeSecrets }),
    (backup) => {
      const url = URL.createObjectURL(backup);
      const link = document.createElement("a");
      link.href = url;
      link.download = `rightthere-${new Date().toISOString().slice(0, 10)}.backup`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPassphrase("");
    },
  );
  const restore = useSave(
    async () => {
      if (file) await api.backup.restore({ passphrase: filePassphrase, file });
    },
    () => {
      // Everything on the page describes the old data.
      localStorage.removeItem("seen-messages");
      location.reload();
    },
  );
  return (
    <>
      <Form
        title="Make a backup"
        start={false}
        save={create}
        submit="Download backup"
        saved="Downloaded"
        problem={create.isError && errorText(create.error, "Could not make the backup.")}
        onSubmit={() => create.mutate(undefined)}
      >
        <FormPart>
          <FormField
            label="Passphrase"
            help={`At least ${MIN_PASSPHRASE} characters. Nobody can open the file without it, not even you.`}
            missing={!passphrase && "Make up a passphrase and keep it safe."}
            problem={passphrase.length < MIN_PASSPHRASE && tooShort(passphrase)}
          >
            {(control) => (
              <SecretInput {...control} fresh value={passphrase} onValueChange={setPassphrase} />
            )}
          </FormField>
        </FormPart>
        <SettingsSwitchRow
          label="Include vault keys"
          description="Only turn this on for a file you keep safe."
          checked={includeSecrets}
          onCheckedChange={setIncludeSecrets}
        />
      </Form>
      <Form
        title="Restore a backup"
        start={false}
        save={restore}
        submit="Restore"
        quiet
        onSubmit={() => {
          restore.reset();
          setConfirming(true);
        }}
        confirm={{
          asking: confirming,
          question: "Replace everything with this backup?",
          description:
            "The bots, chats and memory you have now are deleted for good. Make a backup of them first if you may want them.",
          confirmLabel: "Replace everything",
          busy: restore.isPending,
          onCancel: () => setConfirming(false),
          onConfirm: () => restore.mutate(undefined, { onError: () => setConfirming(false) }),
        }}
      >
        <FormPart>
          <FormField label="Backup file" missing={!file && "Choose the file."}>
            {(control) => (
              <div className="relative flex h-9 items-center gap-2 rounded-lg border border-input bg-ink/[0.04] ps-3 pe-1 has-focus-visible:border-focus has-focus-visible:ring-3 has-focus-visible:ring-focus/20 has-aria-invalid:border-danger">
                <input
                  {...control}
                  type="file"
                  accept=".backup"
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <FileLock2 aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
                <span
                  className={`min-w-0 flex-1 truncate text-body ${file ? "" : "text-placeholder"}`}
                >
                  {file?.name ?? "No file chosen"}
                </span>
                <span
                  aria-hidden="true"
                  className="rounded-full bg-ink/[0.06] px-3 py-[5px] text-body-sm font-medium"
                >
                  Choose file
                </span>
              </div>
            )}
          </FormField>
          <FormField
            label="Its passphrase"
            missing={!filePassphrase && "Enter the passphrase you gave this file."}
            problem={filePassphrase.length < MIN_PASSPHRASE && tooShort(filePassphrase)}
            failed={
              restore.isError &&
              errorText(restore.error, "Could not restore the backup. Nothing was changed.")
            }
          >
            {(control) => (
              <SecretInput {...control} value={filePassphrase} onValueChange={setFilePassphrase} />
            )}
          </FormField>
        </FormPart>
      </Form>
    </>
  );
}

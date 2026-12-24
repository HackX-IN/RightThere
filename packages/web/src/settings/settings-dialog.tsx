// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.

import { useQueries, useQuery } from "@tanstack/react-query";
import {
  Blocks,
  Brain,
  CalendarClock,
  ChartNoAxesColumn,
  Cpu,
  Database,
  History,
  Info,
  Keyboard,
  KeyRound,
  type LucideIcon,
  Search,
  Send,
  Settings,
  Stethoscope,
  Trash2,
  Video,
  Volume2,
  XIcon,
} from "lucide-react";
import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useMemories, useSave } from "../lib/api.ts";
import { ConfirmDialog } from "../shell/dialogs.tsx";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Field, FieldDescription, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { About } from "./about.tsx";
import { ActivityLog } from "./activity.tsx";
import { Diagnostics } from "./diagnostics.tsx";
import { EngineRows } from "./engines.tsx";
import { General } from "./general.tsx";
import { MeetingSettings } from "./meetings.tsx";
import {
  SETTINGS_CONTENT_WIDTH,
  SettingsCard,
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "./rows.tsx";
import { ScheduleSettings } from "./schedules.tsx";
import { Shortcuts } from "./shortcuts.tsx";
import { FormActions, FormCard, SubpageHost } from "./subpage.tsx";
import { TelegramSettings } from "./telegram.tsx";
import { ToolSettings } from "./tools.tsx";
import { Usage } from "./usage.tsx";
import { VoiceSettings } from "./voice.tsx";

export type SettingsSection =
  | "general"
  | "usage"
  | "shortcuts"
  | "models"
  | "tools"
  | "voice"
  | "meetings"
  | "schedules"
  | "telegram"
  | "memory"
  | "vault"
  | "backup"
  | "activity"
  | "diagnostics"
  | "about";

interface PageProps {
  onSection: (section: SettingsSection) => void;
  /** Opens a chat. */
  onOpen: (threadId: string) => void;
  /** Shows a meeting that is going on. */
  onMeeting: (id: string) => void;
}

const GROUPS: { title: string; sections: SettingsSection[] }[] = [
  { title: "You", sections: ["general", "usage", "shortcuts"] },
  { title: "Bots", sections: ["models", "tools", "voice", "meetings", "schedules", "telegram"] },
  { title: "What they know", sections: ["memory", "vault", "backup"] },
  { title: "Trust and help", sections: ["activity", "diagnostics", "about"] },
];

const SECTIONS: Record<
  SettingsSection,
  {
    label: string;
    icon: LucideIcon;
    description?: string;
    content: (props: PageProps) => ReactNode;
  }
> = {
  general: {
    label: "General",
    icon: Settings,
    content: () => <General />,
  },
  usage: {
    label: "Usage",
    icon: ChartNoAxesColumn,
    description: "What your bots did, by day and by bot.",
    content: () => <Usage />,
  },
  shortcuts: {
    label: "Shortcuts",
    icon: Keyboard,
    description: "Faster with the keyboard.",
    content: () => <Shortcuts />,
  },
  models: {
    label: "Models",
    icon: Cpu,
    description: "The AI your bots think with.",
    content: () => <EngineRows />,
  },
  tools: {
    label: "Apps and tools",
    icon: Blocks,
    description: "What your bots can use. Anything that changes something asks you first.",
    content: () => <ToolSettings />,
  },
  voice: {
    label: "Voice",
    icon: Volume2,
    description: "How your bots hear and sound in calls and meetings.",
    content: ({ onSection }) => <VoiceSettings onModels={() => onSection("models")} />,
  },
  meetings: {
    label: "Meetings",
    icon: Video,
    description: "A bot listens in and writes the notes.",
    content: ({ onSection, onOpen, onMeeting }) => (
      <MeetingSettings onVoice={() => onSection("voice")} onOpen={onOpen} onStage={onMeeting} />
    ),
  },
  schedules: {
    label: "Schedules",
    icon: CalendarClock,
    description: "Work your bots start by themselves.",
    content: ({ onOpen }) => <ScheduleSettings onOpen={onOpen} />,
  },
  telegram: {
    label: "Telegram",
    icon: Send,
    description: "Talk to your bots from your phone.",
    content: () => <TelegramSettings />,
  },
  memory: {
    label: "Memory",
    icon: Brain,
    description: "What your bots remember between chats.",
    content: () => <MemoryOverview />,
  },
  vault: {
    label: "Vault",
    icon: KeyRound,
    description: "Keys your bots can use. They are encrypted, and nobody can read them back here.",
    content: () => <VaultSettings />,
  },
  backup: {
    label: "Backup",
    icon: Database,
    description: "One encrypted file with your bots, chats and memory.",
    content: () => <Backup />,
  },
  activity: {
    label: "Activity",
    icon: History,
    description: "Every action a bot asked for, and what became of it.",
    content: () => <ActivityLog />,
  },
  diagnostics: {
    label: "Diagnostics",
    icon: Stethoscope,
    description: "For finding out what is wrong. It holds no messages, names or keys.",
    content: () => <Diagnostics />,
  },
  about: {
    label: "About",
    icon: Info,
    content: () => <About />,
  },
};

export const settingsPages = GROUPS.flatMap(({ sections }) => sections).map((id) => ({
  id,
  label: SECTIONS[id].label,
  icon: SECTIONS[id].icon,
}));

export function SettingsDialog({
  section,
  onClose,
  ...pages
}: PageProps & { section: SettingsSection; onClose: () => void }) {
  const { label, description, content } = SECTIONS[section];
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
        className="flex h-[min(760px,calc(100%-3rem))] w-[min(1040px,calc(100%-3rem))] max-w-none flex-col gap-0 overflow-hidden bg-app p-0 max-md:h-full max-md:w-full max-md:rounded-none sm:max-w-none md:flex-row"
      >
        <nav
          aria-label="Settings"
          className="thin-scroll flex shrink-0 gap-0.5 overflow-x-auto border-edge bg-panel p-3 pe-16 max-md:bg-app max-md:[mask-image:linear-gradient(to_left,transparent_3.5rem,black_5rem)] md:w-[216px] md:flex-col md:overflow-y-auto md:border-e-[0.5px] md:pe-3"
        >
          <label className="mb-2 hidden h-9 shrink-0 items-center gap-2 rounded-full bg-ink/[0.06] ps-3 pe-2 text-body-sm md:flex">
            <Search aria-hidden="true" className="size-4 shrink-0 text-ink-secondary" />
            <input
              aria-label="Search settings"
              placeholder="Search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-secondary"
            />
          </label>
          {GROUPS.map(({ title, sections }) => {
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
                      aria-current={id === section ? "page" : undefined}
                      onClick={() => {
                        if (id === section) back.current?.();
                        else pages.onSection(id);
                      }}
                      className={`flex h-8 shrink-0 items-center gap-2 rounded-lg px-2 text-start text-body-sm whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-focus ${id === section ? "bg-menu-active font-medium" : "hover:bg-menu-hover"}`}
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
        <div className="thin-scroll min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] overscroll-contain px-4 pt-6 pb-12 md:ps-8 md:pe-16">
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
              {bot.name}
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
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const nameId = useId();
  const valueId = useId();
  const add = useSave(
    () => api.secrets.set({ name, value }),
    () => {
      setName("");
      setValue("");
    },
  );
  const remove = useSave(
    (secret: string) => api.secrets.delete({ name: secret }),
    () => setDeleting(null),
  );
  return (
    <>
      {names.data?.length ? null : (
        <SettingsCard>
          <EmptyState
            look={{ kind: "robot", color: "#3d8bff" }}
            icon={KeyRound}
            title={names.isError ? "Could not load your keys" : "Your vault is empty"}
          >
            Keys you save here are encrypted on this computer. Bots use them without ever seeing
            them.
          </EmptyState>
        </SettingsCard>
      )}
      {names.data?.length ? (
        <SettingsGroup title="Saved keys">
          {names.data?.map((secret) => (
            <SettingsRow
              key={secret}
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
          ))}
        </SettingsGroup>
      ) : null}
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate(undefined);
        }}
      >
        <h3 className="mb-2.5 px-4 text-body-sm font-medium">Add a key</h3>
        <FormCard>
          <Field>
            <FieldLabel htmlFor={nameId}>Name</FieldLabel>
            <Input
              id={nameId}
              value={name}
              maxLength={64}
              autoComplete="off"
              placeholder="weather.api-key"
              onChange={(event) =>
                setName(event.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, "-"))
              }
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={valueId}>Key</FieldLabel>
            <Input
              id={valueId}
              type="password"
              value={value}
              maxLength={10_000}
              autoComplete="off"
              onChange={(event) => setValue(event.target.value)}
            />
            <FieldDescription>Saving an existing name replaces its key.</FieldDescription>
          </Field>
          {add.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              Could not save. A name starts with a letter.
            </p>
          ) : null}
        </FormCard>
        <FormActions>
          <Button type="submit" disabled={!name || !value || add.isPending}>
            Save key
          </Button>
        </FormActions>
      </form>
      {deleting ? (
        <ConfirmDialog
          title={`Delete ${deleting}?`}
          description="Anything that uses this key stops working."
          confirmLabel="Delete key"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting)}
        />
      ) : null}
    </>
  );
}

const MIN_PASSPHRASE = 12;

function Backup() {
  const [passphrase, setPassphrase] = useState("");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [filePassphrase, setFilePassphrase] = useState("");
  const [confirming, setConfirming] = useState(false);
  const ids = { create: useId(), file: useId(), restore: useId() };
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
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(undefined);
        }}
      >
        <SettingsGroup title="Make a backup">
          <SettingsSwitchRow
            label="Include vault keys"
            description="Only turn this on for a file you keep safe."
            checked={includeSecrets}
            onCheckedChange={setIncludeSecrets}
          />
        </SettingsGroup>
        <FormCard>
          <Field>
            <FieldLabel htmlFor={ids.create}>Passphrase</FieldLabel>
            <Input
              id={ids.create}
              type="password"
              autoComplete="new-password"
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
            />
            <FieldDescription>
              At least {MIN_PASSPHRASE} characters. Nobody can open the file without it, not even
              you.
            </FieldDescription>
          </Field>
          {create.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {errorText(create.error, "Could not make the backup.")}
            </p>
          ) : null}
        </FormCard>
        <FormActions>
          <Button type="submit" disabled={passphrase.length < MIN_PASSPHRASE || create.isPending}>
            Download backup
          </Button>
        </FormActions>
      </form>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          restore.reset();
          setConfirming(true);
        }}
      >
        <SettingsGroup title="Restore a backup">
          <SettingsRow
            label={file?.name ?? "No file chosen"}
            control={
              <>
                <input
                  id={ids.file}
                  type="file"
                  accept=".backup"
                  className="peer sr-only"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <label
                  htmlFor={ids.file}
                  className="cursor-pointer rounded-full bg-ink/[0.06] px-3 py-[5px] text-body-sm font-medium peer-focus-visible:outline-2 peer-focus-visible:outline-focus hover:bg-ink/[0.1]"
                >
                  Choose file
                </label>
              </>
            }
          />
        </SettingsGroup>
        <FormCard>
          <Field>
            <FieldLabel htmlFor={ids.restore}>Its passphrase</FieldLabel>
            <Input
              id={ids.restore}
              type="password"
              autoComplete="off"
              value={filePassphrase}
              onChange={(event) => setFilePassphrase(event.target.value)}
            />
          </Field>
          {restore.isError ? (
            <p role="alert" className="text-body-sm text-destructive">
              {errorText(restore.error, "Could not restore the backup. Nothing was changed.")}
            </p>
          ) : null}
        </FormCard>
        <FormActions>
          <Button
            type="submit"
            variant="outline"
            disabled={!file || filePassphrase.length < MIN_PASSPHRASE || restore.isPending}
          >
            Restore
          </Button>
        </FormActions>
      </form>
      {confirming ? (
        <ConfirmDialog
          title="Replace everything with this backup?"
          description="The bots, chats and memory you have now are deleted for good. Make a backup of them first if you may want them."
          confirmLabel="Replace everything"
          busy={restore.isPending}
          failed={false}
          onCancel={() => setConfirming(false)}
          onConfirm={() => restore.mutate(undefined, { onError: () => setConfirming(false) })}
        />
      ) : null}
    </>
  );
}

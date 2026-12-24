// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.

import { useQuery } from "@tanstack/react-query";
import {
  Brain,
  Cpu,
  Database,
  KeyRound,
  type LucideIcon,
  Settings,
  Trash2,
  XIcon,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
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
import { OptionSelect } from "../ui/option-select.tsx";
import { EngineRows } from "./engines.tsx";
import { SETTINGS_CONTENT_WIDTH, SettingsGroup, SettingsRow, SettingsSwitchRow } from "./rows.tsx";

export type SettingsSection = "general" | "models" | "memory" | "vault" | "backup";

const SECTIONS: Record<
  SettingsSection,
  { label: string; icon: LucideIcon; description?: string; content: () => ReactNode }
> = {
  general: { label: "General", icon: Settings, content: () => <General /> },
  models: {
    label: "Models",
    icon: Cpu,
    description: "The AI your bots think with.",
    content: () => <EngineRows />,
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
};

export function SettingsDialog({
  section,
  onSection,
  onClose,
}: {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onClose: () => void;
}) {
  const { label, description, content } = SECTIONS[section];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(760px,calc(100%-2rem))] max-h-[calc(100%-2rem)] w-[min(936px,calc(100%-2rem))] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[936px]"
      >
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Settings"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-3 md:w-[216px] md:flex-col md:overflow-y-auto md:border-e md:border-b-0 md:bg-sidebar"
          >
            {(Object.keys(SECTIONS) as SettingsSection[]).map((id) => {
              const { icon: Icon, label: name } = SECTIONS[id];
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => onSection(id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-body outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${id === section ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                >
                  <Icon className="size-4 shrink-0" strokeWidth={1.75} />
                  {name}
                </button>
              );
            })}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-6 pt-6 pb-5 sm:px-8 sm:pt-7">
              <div className="min-w-0">
                <DialogTitle className="text-heading2 font-medium text-foreground">
                  {label}
                </DialogTitle>
                {description ? (
                  <DialogDescription className="mt-1 text-body text-muted-foreground">
                    {description}
                  </DialogDescription>
                ) : null}
              </div>
              <DialogClose
                aria-label="Close settings"
                render={<Button variant="ghost" size="icon-sm" />}
              >
                <XIcon />
              </DialogClose>
            </header>
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-6 pb-6 sm:px-8 sm:pb-8">
              <div key={section} className={`space-y-8 ${SETTINGS_CONTENT_WIDTH}`}>
                {content()}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;
type Theme = (typeof THEMES)[number]["value"];

function General() {
  const id = useId();
  const [theme, setTheme] = useState<Theme>(
    () => THEMES.find(({ value }) => value === localStorage.getItem("theme"))?.value ?? "system",
  );
  return (
    <SettingsGroup>
      <SettingsRow
        label="Appearance"
        labelFor={id}
        control={
          <OptionSelect
            id={id}
            className="w-40"
            value={theme}
            options={THEMES}
            onValueChange={(next) => {
              setTheme(next);
              if (next === "system") localStorage.removeItem("theme");
              else localStorage.setItem("theme", next);
              const light = matchMedia("(prefers-color-scheme: light)").matches;
              document.documentElement.dataset.theme =
                next === "system" ? (light ? "light" : "dark") : next;
            }}
          />
        }
      />
      <SettingsRow
        label="Where your bots live"
        description={`This computer, ${location.host}. Nothing is stored anywhere else.`}
      />
    </SettingsGroup>
  );
}

function MemoryOverview() {
  const bots = useBots();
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
        {names.data?.length ? null : (
          <SettingsRow
            label={
              <span className="text-muted-foreground">
                {names.isError ? "Could not load your keys." : "No keys yet"}
              </span>
            }
          />
        )}
      </SettingsGroup>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate(undefined);
        }}
      >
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
        <Button type="submit" disabled={!name || !value || add.isPending}>
          Save key
        </Button>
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
        className="space-y-4"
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
            At least {MIN_PASSPHRASE} characters. Nobody can open the file without it, not even you.
          </FieldDescription>
        </Field>
        {create.isError ? (
          <p role="alert" className="text-body-sm text-destructive">
            {errorText(create.error, "Could not make the backup.")}
          </p>
        ) : null}
        <Button type="submit" disabled={passphrase.length < MIN_PASSPHRASE || create.isPending}>
          Download backup
        </Button>
      </form>
      <form
        className="space-y-4"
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
                  className="cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-body font-medium peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 hover:bg-accent"
                >
                  Choose file
                </label>
              </>
            }
          />
        </SettingsGroup>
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
        <Button
          type="submit"
          variant="outline"
          disabled={!file || filePassphrase.length < MIN_PASSPHRASE || restore.isPending}
        >
          Restore
        </Button>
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

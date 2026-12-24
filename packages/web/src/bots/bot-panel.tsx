// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, Apache-2.0. Changed for RightThere; see NOTICE.
import { ChevronDown, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ArtifactCard } from "../chat/artifact.tsx";
import {
  api,
  type Bot,
  errorText,
  type Memory,
  type Thread,
  useArtifacts,
  useEngines,
  useMemories,
  useSave,
  useSkills,
} from "../lib/api.ts";
import { SettingsGroup, SettingsRow, SettingsSwitchRow } from "../settings/rows.tsx";
import { ConfirmDialog, RenameDialog } from "../shell/dialogs.tsx";
import { PanelHeader } from "../shell/panel-header.tsx";
import { openThread } from "../shell/route.ts";
import { DeleteChatDialog } from "../shell/sidebar.tsx";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { BotAvatar, readLook, writeLook } from "./avatar.tsx";
import { InlineName } from "./inline-name.tsx";
import { LookPicker } from "./look-picker.tsx";
import { MODELS } from "./models.ts";

type Change = Omit<Parameters<typeof api.bots.update>[0], "id">;

export function BotPanel({
  bot,
  thread,
  onClose,
  onOpen,
}: {
  bot: Bot;
  thread: Thread;
  onClose: () => void;
  onOpen: (threadId: string) => void;
}) {
  const [dialog, setDialog] = useState<"duplicate" | "delete" | "delete-chat" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const settingsId = useId();
  const artifacts = useArtifacts(thread.id);
  const save = useSave((change: Change) => api.bots.update({ id: bot.id, ...change }));
  const newChat = useSave(
    () => api.threads.create({ title: "New chat", botIds: [bot.id] }),
    ({ id }) => onOpen(id),
  );
  const remove = useSave(
    () => api.bots.delete({ id: bot.id }),
    () => openThread(null),
  );
  const look = readLook(bot.avatar, bot.id);
  return (
    <>
      <PanelHeader
        onClose={onClose}
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="floating" size="icon-lg" aria-label="More actions" />}
            >
              <MoreHorizontal className="size-4.5" strokeWidth={1.75} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => newChat.mutate(undefined)}>
                New chat with {bot.name}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDialog("duplicate")}>
                Duplicate bot
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete-chat")}>
                Delete this chat
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
                Delete bot
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      <div className="flex flex-col items-center pb-5 text-center">
        <Popover>
          <PopoverTrigger
            aria-label="Change how it looks"
            className="mb-4 rounded-full outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <BotAvatar key={look.kind} look={look} size={76} />
          </PopoverTrigger>
          <PopoverContent className="w-80 p-4">
            <LookPicker
              value={look}
              onChange={(next) => save.mutate({ avatar: writeLook(next) })}
            />
          </PopoverContent>
        </Popover>
        <InlineName value={bot.name} maxLength={40} onSave={(name) => save.mutate({ name })} />
        {save.isError ? (
          <p role="alert" className="mt-2 text-body-sm text-destructive">
            {errorText(save.error, "Could not save that change.")}
          </p>
        ) : null}
      </div>
      <div className="space-y-6">
        {artifacts.data?.length ? (
          <PanelSection label="Artifacts">
            <div className="space-y-2">
              {artifacts.data.map((artifact) => (
                <ArtifactCard key={artifact.id} artifact={artifact} wide />
              ))}
            </div>
          </PanelSection>
        ) : null}
        <Memories bot={bot} />
        <div>
          <SectionHeading variant="label" className="flex min-h-6 items-center">
            <button
              type="button"
              aria-expanded={settingsOpen}
              aria-controls={settingsId}
              onClick={() => setSettingsOpen(!settingsOpen)}
              className="-my-2 flex min-h-10 w-full items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Settings
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 transition-transform ${settingsOpen ? "rotate-180" : ""}`}
              />
            </button>
          </SectionHeading>
          <div id={settingsId} hidden={!settingsOpen} className="space-y-6 pt-2">
            <ModelSettings bot={bot} onChange={(change) => save.mutate(change)} />
            <LongText
              label="Instructions"
              placeholder="What is this bot for, and how should it work?"
              value={bot.role}
              onSave={(role) => api.bots.update({ id: bot.id, role })}
            />
            <SkillSwitches bot={bot} onChange={(skillIds) => save.mutate({ skillIds })} />
            {thread.summary ? <Summary thread={thread} /> : null}
          </div>
        </div>
      </div>
      {dialog === "duplicate" ? (
        <RenameDialog
          title={`Duplicate ${bot.name}`}
          value={`${bot.name} 2`.slice(0, 40)}
          maxLength={40}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const copy = await api.bots.duplicate({ id: bot.id, name });
            const { id } = await api.threads.create({ title: name, botIds: [copy.id] });
            onOpen(id);
          }}
        />
      ) : null}
      {dialog === "delete" ? (
        <ConfirmDialog
          title={`Delete ${bot.name}?`}
          description="The bot, its memory and its own chats are deleted for good. What it said in groups stays."
          confirmLabel="Delete bot"
          busy={remove.isPending}
          failed={remove.isError}
          onCancel={() => setDialog(null)}
          onConfirm={() => remove.mutate(undefined)}
        />
      ) : null}
      {dialog === "delete-chat" ? (
        <DeleteChatDialog thread={thread} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

export function PanelSection({
  label,
  action,
  children,
}: {
  label: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex min-h-6 items-center justify-between">
        <SectionHeading variant="label">{label}</SectionHeading>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Saves when the owner leaves the box. */
export function LongText({
  label,
  placeholder,
  value,
  onSave,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onSave: (value: string) => Promise<unknown>;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSave(onSave, () => setDraft(null));
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-label font-medium text-muted-foreground">
        {label}
      </label>
      <Textarea
        id={id}
        className="field-sizing-content max-h-96 min-h-20 resize-none"
        placeholder={placeholder}
        maxLength={8000}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() !== value) save.mutate(draft.trim());
        }}
      />
      {save.isError ? (
        <p role="alert" className="text-body-sm text-destructive">
          Could not save. Your text is still here.
        </p>
      ) : null}
    </div>
  );
}

export function Summary({ thread }: { thread: Thread }) {
  return (
    <LongText
      label="Summary of the older messages"
      value={thread.summary}
      onSave={(summary) => api.threads.setSummary({ id: thread.id, summary })}
    />
  );
}

function ModelSettings({ bot, onChange }: { bot: Bot; onChange: (change: Change) => void }) {
  const engines = useEngines();
  const engineId = useId();
  const modelId = useId();
  const known = MODELS.some(({ value }) => value === bot.model);
  const options = [...MODELS, ...(known ? [] : [{ value: bot.model, label: bot.model }])];
  const providers = engines.data ?? [];
  return (
    <SettingsGroup>
      {providers.length > 1 ? (
        <SettingsRow
          label="Provider"
          labelFor={engineId}
          control={
            <OptionSelect
              id={engineId}
              className="w-40"
              value={bot.engine}
              options={providers.map(({ engine }) => ({ value: engine, label: engine }))}
              onValueChange={(engine) => onChange({ engine })}
            />
          }
        />
      ) : null}
      <SettingsRow
        label="Model"
        labelFor={modelId}
        control={
          <OptionSelect
            id={modelId}
            className="w-44"
            value={bot.model}
            options={options}
            onValueChange={(model) => onChange({ model })}
          />
        }
      />
    </SettingsGroup>
  );
}

function SkillSwitches({ bot, onChange }: { bot: Bot; onChange: (ids: string[]) => void }) {
  const skills = useSkills();
  if (!skills.data?.length) return null;
  return (
    <PanelSection label="Skills">
      <SettingsGroup>
        {skills.data.map((skill) => (
          <SettingsSwitchRow
            key={skill.id}
            label={skill.name}
            description={skill.description}
            checked={bot.skillIds.includes(skill.id)}
            onCheckedChange={(on) =>
              onChange(
                on ? [...bot.skillIds, skill.id] : bot.skillIds.filter((id) => id !== skill.id),
              )
            }
          />
        ))}
      </SettingsGroup>
    </PanelSection>
  );
}

function Memories({ bot }: { bot: Bot }) {
  const memories = useMemories(bot.id);
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const remove = useSave((id: string) => api.memories.delete({ id }));
  return (
    <PanelSection
      label="Memory"
      action={
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Add a memory"
          onClick={() => setEditing("new")}
        >
          <Plus className="size-4" />
        </Button>
      }
    >
      {memories.data?.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {memories.data.map((memory) => (
            <li key={memory.id} className="group/memory flex items-start gap-1 py-2.5 ps-3.5 pe-2">
              <span dir="auto" className="min-w-0 flex-1 py-0.5 text-body wrap-anywhere">
                {memory.text}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={`Edit: ${memory.text}`}
                onClick={() => setEditing(memory)}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                variant="destructive-ghost"
                size="icon-xs"
                aria-label={`Forget: ${memory.text}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(memory.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          {memories.isError
            ? "Could not load its memory."
            : `Nothing yet. ${bot.name} saves what matters as you talk.`}
        </p>
      )}
      {editing ? (
        <RenameDialog
          title={editing === "new" ? "Add a memory" : "Edit memory"}
          value={editing === "new" ? "" : editing.text}
          maxLength={500}
          onClose={() => setEditing(null)}
          onSave={(text) =>
            editing === "new"
              ? api.memories.add({ botId: bot.id, text })
              : api.memories.update({ id: editing.id, text })
          }
        />
      ) : null}
    </PanelSection>
  );
}

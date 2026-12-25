// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { Brain, Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ArtifactCard } from "../chat/artifact.tsx";
import {
  api,
  type Bot,
  errorText,
  type Memory,
  type Thread,
  useArtifacts,
  useMemories,
  useSave,
  useSkills,
} from "../lib/api.ts";
import { SettingsGroup, SettingsSwitchRow } from "../settings/rows.tsx";
import { BotTools } from "../settings/tools.tsx";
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
import { SavedMark } from "../ui/form.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { SectionHeading } from "../ui/section-heading.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { BotAvatar, readLook, writeLook } from "./avatar.tsx";
import { Documents } from "./documents.tsx";
import { InlineName } from "./inline-name.tsx";
import { LookPicker } from "./look-picker.tsx";
import { ModelPicker } from "./model-picker.tsx";
import { PanelHome } from "./panel-home.tsx";

type Change = Omit<Parameters<typeof api.bots.update>[0], "id">;

export function BotPanel({
  bot,
  thread,
  onClose,
  onOpen,
  onOpenTools,
  onOpenSchedules,
  onNewChat,
  onOpenWork,
}: {
  bot: Bot;
  thread: Thread;
  onClose: () => void;
  onOpen: (threadId: string) => void;
  onOpenTools: () => void;
  onOpenSchedules: () => void;
  onNewChat: () => void;
  onOpenWork: () => void;
}) {
  const [dialog, setDialog] = useState<"duplicate" | "delete" | "delete-chat" | null>(null);
  const [tab, setTab] = useState<Tab>("Details");
  const artifacts = useArtifacts(thread.id);
  const save = useSave((change: Change) => api.bots.update({ id: bot.id, ...change }));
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
              render={<Button variant="round" size="icon-lg" aria-label="More actions" />}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={onNewChat}>New chat with {bot.name}</DropdownMenuItem>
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
            className="mb-3 rounded-2xl outline-none transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <BotAvatar key={look.kind} look={look} size={88} />
          </PopoverTrigger>
          <PopoverContent className="w-96 p-4">
            <LookPicker
              value={look}
              onChange={(next) => save.mutate({ avatar: writeLook(next) })}
            />
          </PopoverContent>
        </Popover>
        <InlineName value={bot.name} maxLength={40} onSave={(name) => save.mutate({ name })} />
        {save.isError ? (
          <p role="alert" className="mt-2 text-body-sm text-danger">
            {errorText(save.error, "Could not save that change.")}
          </p>
        ) : null}
      </div>
      <Tabs value={tab} onChange={setTab} />
      <div className="mt-5 space-y-6">
        {tab === "Details" ? (
          <PanelHome
            bot={bot}
            thread={thread}
            onOpen={onOpen}
            onNewChat={onNewChat}
            onOpenTools={onOpenTools}
            onOpenSchedules={onOpenSchedules}
            onOpenWork={onOpenWork}
          />
        ) : null}
        {tab === "Settings" ? (
          <>
            <ModelSettings bot={bot} onChange={(change) => save.mutate(change)} />
            <LongText
              label="Instructions"
              placeholder="What is this bot for, and how should it work?"
              value={bot.role}
              onSave={(role) => api.bots.update({ id: bot.id, role })}
            />
            <BotTools botId={bot.id} onManage={onOpenTools} />
            <SkillSwitches bot={bot} onChange={(skillIds) => save.mutate({ skillIds })} />
          </>
        ) : null}
        {tab === "Memory" ? (
          <>
            <Memories bot={bot} />
            {thread.summary ? <Summary thread={thread} /> : null}
          </>
        ) : null}
        {tab === "Library" ? <Documents bot={bot} /> : null}
        {tab === "Library" ? (
          <div className="space-y-2">
            {artifacts.data?.map((artifact) => (
              <ArtifactCard key={artifact.id} artifact={artifact} wide />
            ))}
            {artifacts.data?.length ? null : (
              <p className="px-1 text-center text-body-sm text-ink-secondary">
                {artifacts.isError
                  ? "Could not load this."
                  : `Documents, tables and charts that ${bot.name} makes in this chat appear here.`}
              </p>
            )}
          </div>
        ) : null}
      </div>
      {dialog === "duplicate" ? (
        <RenameDialog
          title={`Duplicate ${bot.name}`}
          description="A new bot with the same instructions, tools and skills."
          icon={Copy}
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

const TABS = ["Details", "Memory", "Library", "Settings"] as const;
type Tab = (typeof TABS)[number];

function Tabs({ value, onChange }: { value: Tab; onChange: (tab: Tab) => void }) {
  return (
    <div role="tablist" className="flex justify-center gap-1">
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === value}
          onClick={() => onChange(tab)}
          className={`h-7 rounded-full px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-focus ${tab === value ? "bg-ink/[0.1] font-medium" : "text-ink-secondary hover:bg-ink/[0.06] hover:text-ink"}`}
        >
          {tab}
        </button>
      ))}
    </div>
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
      <div className="mb-1 flex min-h-7 items-center justify-between px-4">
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
      <div className="flex min-h-[18px] items-center justify-between gap-3 px-4">
        <label htmlFor={id} className="text-body-sm font-medium">
          {label}
        </label>
        <span role="status">{save.isSuccess && draft === null ? <SavedMark /> : null}</span>
      </div>
      <Textarea
        id={id}
        className="field-sizing-content max-h-96 min-h-24 resize-none rounded-xl border-transparent bg-menu px-4 py-3 settings-card"
        placeholder={placeholder}
        maxLength={8000}
        value={draft ?? value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() !== value) save.mutate(draft.trim());
        }}
      />
      {save.isError ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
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

/** A new provider is saved together with its model, so the bot never holds a pair that cannot run. */
function ModelSettings({ bot, onChange }: { bot: Bot; onChange: (change: Change) => void }) {
  const [engine, setEngine] = useState<string | null>(null);
  return (
    <ModelPicker
      value={
        engine
          ? { engine, model: null }
          : { engine: bot.engine, model: bot.model, effort: bot.effort }
      }
      onChange={(choice) => {
        if (choice.engine === bot.engine && choice.model === null) setEngine(null);
        else if (choice.model === null) setEngine(choice.engine);
        else {
          onChange({ engine: choice.engine, model: choice.model, effort: choice.effort });
          setEngine(null);
        }
      }}
    />
  );
}

function SkillSwitches({ bot, onChange }: { bot: Bot; onChange: (ids: string[]) => void }) {
  const skills = useSkills();
  if (!skills.data?.length) return null;
  return (
    <SettingsGroup title="Skills">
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
        <ul className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
          {memories.data.map((memory) => (
            <li key={memory.id} className="group/memory flex items-start gap-1 py-2.5 ps-3.5 pe-2">
              <span dir="auto" className="min-w-0 flex-1 py-0.5 text-body wrap-anywhere">
                {memory.text}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-ink-secondary"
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
        <p className="px-4 text-body-sm text-ink-secondary">
          {memories.isError
            ? "Could not load its memory."
            : `Nothing yet. ${bot.name} saves what matters as you talk.`}
        </p>
      )}
      {editing ? (
        <RenameDialog
          title={editing === "new" ? "Add a memory" : "Edit memory"}
          description={`${bot.name} keeps it in mind in every chat.`}
          icon={Brain}
          label="What to remember"
          placeholder="Prefers trains to planes."
          value={editing === "new" ? "" : editing.text}
          long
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

// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useId, useState } from "react";
import { ArtifactCard } from "../chat/artifact.tsx";
import { api, type Bot, type Thread, useArtifacts, useSave } from "../lib/api.ts";
import { PanelHeader } from "../shell/panel-header.tsx";
import { DeleteChatDialog } from "../shell/sidebar.tsx";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, GroupAvatar, readLook } from "./avatar.tsx";
import { PanelSection, Summary } from "./bot-panel.tsx";
import { InlineName } from "./inline-name.tsx";

const MIN = 2;
const MAX = 8;

export function CreateGroupPanel({
  bots,
  onClose,
  onCreated,
}: {
  bots: Bot[];
  onClose: () => void;
  onCreated: (threadId: string) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const create = useSave(
    () => api.threads.create({ title: name.trim(), botIds: picked }),
    ({ id }) => onCreated(id),
  );
  const shown = bots.filter((bot) => bot.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <PanelHeader title="New group" closeLabel="Cancel new group" onClose={onClose} />
      <form
        className="flex h-[calc(100%-60px)] min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(undefined);
        }}
      >
        {create.isError ? (
          <p role="alert" className="mb-3 text-body text-danger">
            Could not create the group.
          </p>
        ) : null}
        <label htmlFor={nameId} className="block text-body text-ink-secondary">
          Name
        </label>
        <Input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name this group"
          maxLength={60}
          className="mt-2"
        />
        <div className="mt-5 text-body text-ink-secondary">Members ({picked.length})</div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter bots"
          aria-label="Filter bots"
          className="mt-2"
        />
        <p className="mt-2 text-body text-ink-secondary">
          Pick {MIN}–{MAX}
        </p>
        <div className="thin-scroll mt-2 min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto">
          {shown.map((bot) => {
            const checked = picked.includes(bot.id);
            return (
              // biome-ignore lint/a11y/noLabelWithoutControl: Base UI's checkbox renders the input.
              <label
                key={bot.id}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 ${checked ? "bg-raised" : "hover:bg-ink/[0.06]"}`}
              >
                <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} />
                <span className="flex-1 truncate text-body font-medium" dir="auto">
                  {bot.name}
                </span>
                <Checkbox
                  checked={checked}
                  disabled={!checked && picked.length >= MAX}
                  onCheckedChange={() =>
                    setPicked(checked ? picked.filter((id) => id !== bot.id) : [...picked, bot.id])
                  }
                />
              </label>
            );
          })}
          {shown.length === 0 ? (
            <p className="px-2.5 py-2.5 text-body text-ink-secondary">No bots match</p>
          ) : null}
        </div>
        <Button
          type="submit"
          className="mt-5 w-full"
          disabled={!name.trim() || picked.length < MIN || create.isPending}
        >
          Create group
        </Button>
      </form>
    </>
  );
}

export function GroupPanel({
  thread,
  members,
  onClose,
}: {
  thread: Thread;
  members: Bot[];
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const artifacts = useArtifacts(thread.id);
  const rename = useSave((title: string) => api.threads.rename({ id: thread.id, title }));
  return (
    <>
      <PanelHeader onClose={onClose} />
      <div className="flex flex-col items-center gap-4 pb-5 text-center">
        <GroupAvatar members={members.map(({ avatar, id }) => readLook(avatar, id))} size={76} />
        <InlineName value={thread.title} maxLength={120} onSave={(title) => rename.mutate(title)} />
        {rename.isError ? (
          <p role="alert" className="text-body-sm text-danger">
            Could not save that name.
          </p>
        ) : null}
      </div>
      <div className="space-y-6">
        <PanelSection label={`Members (${members.length})`}>
          <ul className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
            {members.map((bot) => (
              <li key={bot.id} className="flex items-center gap-3 px-4 py-2">
                <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} />
                <span className="min-w-0 truncate text-body" dir="auto">
                  {bot.name}
                </span>
              </li>
            ))}
          </ul>
        </PanelSection>
        {artifacts.data?.length ? (
          <PanelSection label="Artifacts">
            <div className="space-y-2">
              {artifacts.data.map((artifact) => (
                <ArtifactCard key={artifact.id} artifact={artifact} wide />
              ))}
            </div>
          </PanelSection>
        ) : null}
        {thread.summary ? <Summary thread={thread} /> : null}
        <Button variant="destructive-secondary" onClick={() => setDeleting(true)}>
          Delete group
        </Button>
      </div>
      {deleting ? <DeleteChatDialog thread={thread} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}

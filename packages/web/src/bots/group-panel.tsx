// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useState } from "react";
import { ArtifactCard } from "../chat/artifact.tsx";
import { api, type Bot, errorText, type Thread, useArtifacts, useSave } from "../lib/api.ts";
import { PanelHeader } from "../shell/panel-header.tsx";
import { DeleteChatDialog } from "../shell/sidebar.tsx";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Form, FormField, FormPart, PlainForms } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, GroupAvatar, readLook } from "./avatar.tsx";
import { PanelSection, Summary } from "./bot-panel.tsx";
import { InlineName } from "./inline-name.tsx";

const MIN = 2;
const MAX = 8;
/** A short list needs no filter. */
const SEARCH_FROM = 7;

export function CreateGroupPanel({
  bots,
  onClose,
  onCreated,
}: {
  bots: Bot[];
  onClose: () => void;
  onCreated: (threadId: string) => void;
}) {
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
      <p className="text-body-sm text-ink-secondary">
        One chat where your bots work together and ask each other.
      </p>
      <PlainForms value={true}>
        <Form
          className="mt-3"
          save={create}
          submit="Create group"
          problem={create.isError && errorText(create.error, "Could not create the group.")}
          onSubmit={() => create.mutate(undefined)}
          onCancel={onClose}
        >
          <FormPart>
            <FormField label="Name" missing={!name.trim() && "Give the group a name."}>
              {(control) => (
                <Input
                  {...control}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Name this group"
                  maxLength={60}
                />
              )}
            </FormField>
            <FormField
              label={`Members (${picked.length})`}
              help={picked.length >= MAX ? `A group has up to ${MAX} bots.` : undefined}
              missing={picked.length < MIN && `Pick at least ${MIN} bots.`}
            >
              {bots.length > SEARCH_FROM ? (
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter bots"
                  aria-label="Filter bots"
                  className="mb-2"
                />
              ) : null}
              <div className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
                {shown.map((bot) => {
                  const checked = picked.includes(bot.id);
                  return (
                    // biome-ignore lint/a11y/noLabelWithoutControl: Base UI's checkbox renders the input.
                    <label
                      key={bot.id}
                      className="flex min-h-[50px] w-full cursor-pointer items-center gap-3 px-3.5 py-2 first:rounded-t-xl last:rounded-b-xl hover:bg-ink/[0.03]"
                    >
                      <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} />
                      <span className="min-w-0 flex-1 truncate text-body" dir="auto">
                        {bot.name}
                      </span>
                      <Checkbox
                        checked={checked}
                        disabled={!checked && picked.length >= MAX}
                        onCheckedChange={() =>
                          setPicked(
                            checked ? picked.filter((id) => id !== bot.id) : [...picked, bot.id],
                          )
                        }
                      />
                    </label>
                  );
                })}
                {shown.length === 0 ? (
                  <p className="px-3.5 py-3 text-body-sm text-ink-secondary">No bots match</p>
                ) : null}
              </div>
            </FormField>
          </FormPart>
        </Form>
      </PlainForms>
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

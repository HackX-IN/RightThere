// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useContext, useState } from "react";
import { ArtifactCard } from "../chat/artifact.tsx";
import { api, type Bot, errorText, type Thread, useArtifacts, useSave } from "../lib/api.ts";
import { PanelHeader } from "../shell/panel-header.tsx";
import { DeleteChatDialog } from "../shell/sidebar.tsx";
import { Button } from "../ui/button.tsx";
import { Checkbox } from "../ui/checkbox.tsx";
import { Form, FormField, FormPart, PlainForms } from "../ui/form.tsx";
import { Input } from "../ui/input.tsx";
import { BotAvatar, GroupAvatar, readLook } from "./avatar.tsx";
import { aboutBot, PERMISSION_NAMES, ShowBot } from "./bot-card.tsx";
import { PanelSection, Summary } from "./bot-panel.tsx";
import { InlineName } from "./inline-name.tsx";
import { ModelMenu } from "./model-menu.tsx";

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
  const messages = useMessages(thread.id);
  const replies = new Map<string, number>();
  for (const { botId } of messages) {
    if (botId) replies.set(botId, (replies.get(botId) ?? 0) + 1);
  }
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
        <Numbers thread={thread} artifacts={artifacts.data?.length ?? 0} />
        <PanelSection label={`Members (${members.length})`}>
          <ul className="settings-card divide-y-[0.5px] divide-edge rounded-xl bg-menu">
            {members.map((bot) => (
              <Member key={bot.id} bot={bot} replies={replies.get(bot.id) ?? 0} />
            ))}
          </ul>
          <p className="mt-2 px-1 text-label text-ink-tertiary">
            Write <span className="font-medium text-ink-secondary">@{members[0]?.name}</span> to
            choose who answers. Without a name, the one that fits best does.
          </p>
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

function useMessages(threadId: string) {
  const { data } = useQuery({
    queryKey: ["messages", threadId],
    queryFn: () => api.messages.list({ threadId }),
  });
  return data?.messages ?? [];
}

/** How busy the group has been, at a glance. */
function Numbers({ thread, artifacts }: { thread: Thread; artifacts: number }) {
  const messages = useMessages(thread.id);
  const files = messages.reduce((sum, message) => sum + message.files.length, 0);
  return (
    <dl className="grid grid-cols-3 gap-2 text-center">
      {[
        ["Messages", messages.length],
        ["Files", files],
        ["Artifacts", artifacts],
      ].map(([label, count]) => (
        <div key={label} className="settings-card flex flex-col rounded-xl bg-menu py-2.5">
          <dt className="order-2 text-label text-ink-tertiary">{label}</dt>
          <dd className="text-body-lg font-semibold tabular-nums">{count}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One bot of the group: who it is, the way to its own chat, and the model it thinks with. */
function Member({ bot, replies }: { bot: Bot; replies: number }) {
  const show = useContext(ShowBot);
  return (
    <li className="space-y-1.5 px-3 py-2.5">
      <button
        type="button"
        aria-label={`Open ${bot.name}`}
        onClick={() => show(bot.id, true)}
        className="group/member flex w-full items-center gap-3 rounded-lg text-start outline-none focus-visible:outline-2 focus-visible:outline-focus"
      >
        <BotAvatar look={readLook(bot.avatar, bot.id)} size={34} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-body font-medium">
            {bot.name}
          </span>
          <span dir="auto" className="block truncate text-label text-ink-tertiary">
            {aboutBot(bot) || "No instructions yet"}
          </span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-ink-tertiary group-hover/member:text-ink"
        />
      </button>
      <div className="flex items-center justify-between gap-2 ps-[46px]">
        <ModelMenu bot={bot} inPanel />
        <span className="shrink-0 text-label text-ink-tertiary">
          {replies} {replies === 1 ? "reply" : "replies"} · {PERMISSION_NAMES[bot.permission]}
        </span>
      </div>
    </li>
  );
}

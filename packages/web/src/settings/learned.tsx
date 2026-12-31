import { useQueries, useQuery } from "@tanstack/react-query";
import { Brain, Trash2 } from "lucide-react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { readable } from "../chat/actions.tsx";
import {
  api,
  type Bot,
  errorText,
  useBots,
  useMemories,
  useSave,
  useSkillDrafts,
} from "../lib/api.ts";
import { Button } from "../ui/button.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";

/** Everything a bot picked up while working, in one place, each with a way to take it back. */
export function Learned({ onReviewSkill }: { onReviewSkill: (draftId: string) => void }) {
  const bots = useBots();
  const drafts = useSkillDrafts();
  const allowed = useQuery({
    queryKey: ["allowed-for-bots"],
    queryFn: () => api.approvals.allowedForBots(),
  });
  const known = useQueries({
    queries: (bots.data ?? []).map(({ id }) => ({
      queryKey: ["memories", id],
      queryFn: () => api.memories.list({ botId: id }),
    })),
  });
  const discard = useSave((id: string) => api.skills.settle({ id, fields: null }));
  const askAgain = useSave((one: { botId: string; sourceId: string; tool: string }) =>
    api.approvals.askAgainFor(one),
  );
  const all = bots.data ?? [];
  const nameOf = (botId: string) => all.find(({ id }) => id === botId)?.name ?? "A bot";
  const nothing =
    known.every(({ data }) => data?.length === 0) &&
    drafts.data?.length === 0 &&
    allowed.data?.length === 0;
  if (nothing) {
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
  const facts = known.reduce((sum, { data }) => sum + (data?.length ?? 0), 0);
  // A bot with nothing needs no card of its own, so they share one quiet line.
  const empty = all.filter((_, index) => known[index]?.data?.length === 0);
  const rest = all.filter((bot) => !empty.includes(bot));
  const problem = discard.error ?? askAgain.error;
  return (
    <>
      {problem ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          {errorText(problem, "Could not do that.")}
        </p>
      ) : null}
      {drafts.data?.length ? (
        <SettingsGroup title="Suggested skills">
          {drafts.data.map((draft) => (
            <SettingsRow
              key={draft.id}
              label={draft.name}
              description={`${nameOf(draft.botId)} suggests ${draft.skillId ? "a change to this skill" : "this skill"}. Not in use.`}
              control={
                <span className="flex items-center gap-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Review ${draft.name}`}
                    onClick={() => onReviewSkill(draft.id)}
                  >
                    Review
                  </Button>
                  <Button
                    variant="destructive-ghost"
                    size="icon-sm"
                    aria-label={`Throw away: ${draft.name}`}
                    disabled={discard.isPending}
                    onClick={() => discard.mutate(draft.id)}
                  >
                    <Trash2 />
                  </Button>
                </span>
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {allowed.data?.length ? (
        <SettingsGroup title="Allowed without asking">
          {allowed.data.map((one) => (
            <SettingsRow
              key={`${one.botId} ${one.sourceId} ${one.tool}`}
              label={`${readable(one.tool)} in ${one.source}`}
              description={`Only ${nameOf(one.botId)}`}
              control={
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Ask again for ${readable(one.tool)}, ${nameOf(one.botId)}`}
                  disabled={askAgain.isPending}
                  onClick={() => askAgain.mutate(one)}
                >
                  Ask again
                </Button>
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {facts > 0 ? (
        <p aria-live="polite" className="px-4 text-body-sm text-ink-secondary">
          {facts} {facts === 1 ? "thing" : "things"} remembered by {rest.length}{" "}
          {rest.length === 1 ? "bot" : "bots"}.
        </p>
      ) : null}
      {rest.map((bot) => (
        <BotMemories key={bot.id} bot={bot} />
      ))}
      {empty.length > 0 ? (
        <SettingsGroup title="Nothing remembered yet">
          <ul className="flex flex-wrap gap-2 p-3">
            {empty.map((bot) => (
              <li
                key={bot.id}
                className="flex items-center gap-2 rounded-full bg-ink/[0.05] py-1 ps-1.5 pe-3 text-body-sm text-ink-secondary"
              >
                <BotAvatar look={readLook(bot.avatar, bot.id)} size={22} />
                {bot.name}
              </li>
            ))}
          </ul>
        </SettingsGroup>
      ) : null}
    </>
  );
}

function BotMemories({ bot }: { bot: Bot }) {
  const memories = useMemories(bot.id);
  const remove = useSave((memoryId: string) => api.memories.delete({ id: memoryId }));
  const look = readLook(bot.avatar, bot.id);
  const count = memories.data?.length ?? 0;
  return (
    <SettingsGroup
      title={
        <span className="flex items-center gap-2">
          <BotAvatar look={look} size={28} />
          <span className="min-w-0 break-words">{bot.name}</span>
        </span>
      }
      action={
        count > 0 ? (
          <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-label text-ink-secondary tabular-nums">
            {count}
          </span>
        ) : null
      }
    >
      {memories.data?.map((memory) => (
        <SettingsRow
          key={memory.id}
          leading={
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full"
              style={{ background: look.color }}
            />
          }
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
      {count === 0 ? (
        <SettingsRow
          label={
            <span className="text-muted-foreground">
              {memories.isError ? "Could not load this." : "Loading"}
            </span>
          }
        />
      ) : null}
    </SettingsGroup>
  );
}

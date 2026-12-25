// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import { useQuery } from "@tanstack/react-query";
import { Plus, Send } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { BotAvatar, readLook } from "../bots/avatar.tsx";
import { api, errorText, useBots, useSave } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { Field, FieldLabel } from "../ui/field.tsx";
import { Input } from "../ui/input.tsx";
import { OptionSelect } from "../ui/option-select.tsx";
import { EmptyState } from "../ui/scene.tsx";
import { SettingsCard, SettingsGroup, SettingsRow } from "./rows.tsx";
import { FormActions, FormCard, Subpage } from "./subpage.tsx";

const ALL = "all";

export function TelegramSettings() {
  const state = useQuery({ queryKey: ["telegram"], queryFn: () => api.telegram.state() });
  const bots = useBots();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const allow = useSave(
    (person: { userId: number; name: string }) => api.telegram.allow(person),
    () => setUserId(""),
  );
  const forbid = useSave((id: number) => api.telegram.forbid({ userId: id }));
  const remove = useSave(
    (id: string) => api.telegram.remove({ id }),
    () => setRemoving(null),
  );
  const { connections = [], users = [], strangers = [] } = state.data ?? {};
  const problem = allow.error ?? forbid.error;
  const addById = (event: FormEvent) => {
    event.preventDefault();
    allow.mutate({ userId: Number(userId), name: "" });
  };
  return (
    <>
      {connections.length === 0 ? (
        <SettingsCard>
          <EmptyState
            look={{ kind: "frog", color: "#3d8bff" }}
            icon={Send}
            title={state.isError ? "Could not load this page" : "Take your bots with you"}
            action={
              <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" /> Connect a bot
              </Button>
            }
          >
            Create a bot with @BotFather at Telegram, then connect it here. It costs nothing.
          </EmptyState>
        </SettingsCard>
      ) : (
        <SettingsGroup
          title="Telegram bots"
          action={
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Connect
            </Button>
          }
        >
          {connections.map((connection) => {
            const bot = bots.data?.find(({ id }) => id === connection.botId);
            return (
              <ConfirmInline
                key={connection.id}
                asking={removing === connection.id}
                question={`Disconnect @${connection.username}?`}
                description="It stops answering. Your chats and the bot at Telegram stay."
                confirmLabel="Disconnect"
                className="px-4 py-2.5"
                busy={remove.isPending}
                failed={remove.isError}
                onCancel={() => setRemoving(null)}
                onConfirm={() => remove.mutate(connection.id)}
              >
                <SettingsRow
                  leading={
                    bot ? (
                      <span className="grid size-9 shrink-0 place-items-center">
                        <BotAvatar look={readLook(bot.avatar, bot.id)} size={32} />
                      </span>
                    ) : (
                      <AppLogo id="telegram" />
                    )
                  }
                  label={`@${connection.username}`}
                  description={
                    connection.problem ? (
                      <span className="text-danger">{connection.problem}</span>
                    ) : (
                      (bot?.name ?? "All bots, you choose who answers")
                    )
                  }
                  control={
                    <Button
                      variant="destructive-ghost"
                      size="sm"
                      className="-me-3"
                      onClick={() => setRemoving(connection.id)}
                    >
                      Disconnect
                    </Button>
                  }
                />
              </ConfirmInline>
            );
          })}
        </SettingsGroup>
      )}

      <SettingsGroup title="Your accounts">
        {users.map((user) => (
          <SettingsRow
            key={user.userId}
            label={user.name || `ID ${user.userId}`}
            description={user.name ? `ID ${user.userId}` : undefined}
            control={
              <Button
                variant="destructive-ghost"
                size="sm"
                className="-me-3"
                disabled={forbid.isPending}
                onClick={() => forbid.mutate(user.userId)}
              >
                Remove
              </Button>
            }
          />
        ))}
        {strangers.map((person) => (
          <SettingsRow
            key={person.userId}
            label={
              <>
                {person.name || "No name"}{" "}
                <span className="text-ink-secondary">wants to write to your bot</span>
              </>
            }
            description={`ID ${person.userId}. Allow only yourself: anyone can use any name.`}
            control={
              <Button
                variant="secondary"
                size="sm"
                disabled={allow.isPending}
                onClick={() => allow.mutate(person)}
              >
                This is me
              </Button>
            }
          />
        ))}
        <form onSubmit={addById} className="flex min-h-[52px] items-center gap-2 px-4 py-2">
          <Input
            aria-label="Your Telegram ID"
            inputMode="numeric"
            placeholder="Telegram ID, only digits"
            value={userId}
            onChange={(event) => setUserId(event.target.value.replace(/\D/g, "").slice(0, 15))}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={!Number(userId) || allow.isPending}
          >
            Allow
          </Button>
        </form>
      </SettingsGroup>
      <p className="px-4 text-body-sm text-ink-secondary">
        Write to your bot at Telegram once and you appear here. Everybody else is ignored. Results
        of schedules and questions for your OK come to Telegram too, and Telegram can read what is
        sent there.
      </p>
      {problem ? (
        <p role="alert" className="px-4 text-body-sm text-danger">
          {errorText(problem, "Could not change it.")}
        </p>
      ) : null}
      {adding ? <ConnectPage onBack={() => setAdding(false)} /> : null}
    </>
  );
}

function ConnectPage({ onBack }: { onBack: () => void }) {
  const ids = { token: useId(), who: useId() };
  const bots = useBots();
  const [token, setToken] = useState("");
  const [who, setWho] = useState(ALL);
  const save = useSave(() => api.telegram.add({ token, botId: who === ALL ? null : who }), onBack);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(undefined);
  };
  return (
    <Subpage
      title="Connect a Telegram bot"
      description="At Telegram, open @BotFather, send /newbot and copy the token it gives you."
      leading={<AppLogo id="telegram" />}
      busy={save.isPending}
      onBack={onBack}
    >
      <form className="space-y-4" onSubmit={submit}>
        <FormCard>
          <Field>
            <FieldLabel htmlFor={ids.token}>Token</FieldLabel>
            <Input
              id={ids.token}
              autoFocus
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={ids.who}>Who answers</FieldLabel>
            <OptionSelect
              id={ids.who}
              className="w-full"
              value={who}
              options={[
                { value: ALL, label: "All bots, I choose at Telegram" },
                ...(bots.data ?? []).map(({ id, name }) => ({ value: id, label: name })),
              ]}
              onValueChange={setWho}
            />
          </Field>
          {save.isError ? (
            <p role="alert" className="text-body-sm text-danger">
              {errorText(save.error, "This is not a token from BotFather.")}
            </p>
          ) : null}
        </FormCard>
        <FormActions>
          <Button type="submit" disabled={!token.trim() || save.isPending}>
            Connect
          </Button>
        </FormActions>
      </form>
    </Subpage>
  );
}

import { APPS, type CatalogApp } from "@rightthere/server/app-catalog";
import { Check, LoaderCircle } from "lucide-react";
import { api, useBots, useSave, useThreads } from "../lib/api.ts";
import { useConnect, waitingText } from "../settings/connect.ts";
import { useOpenThreadId } from "../shell/route.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";

/** The app that a bot offers with a link such as `#connect-gmail`. Only apps of our own list. */
export const offeredApp = (href: string): CatalogApp | undefined =>
  APPS.find(({ id }) => href === `#connect-${id}`);

/**
 * A bot can only put this card into the chat. The owner presses the button. Only elements that may
 * stand inside a paragraph, because the link that it replaces does.
 */
export function ConnectCard({ app }: { app: CatalogApp }) {
  const { source, state, tooLittle, url, problem, start, cancel } = useConnect(app);
  const steps = app.access === "key" || app.access === "client" || state === "unavailable";
  const waiting = state === "waiting";
  const done = source !== undefined && !waiting;
  // Connected for the app is not yet switched on for the bot that offered it.
  const openId = useOpenThreadId();
  const chat = useThreads().data?.find(({ id }) => id === openId);
  const bot = useBots().data?.find(({ id }) => chat?.kind === "direct" && id === chat.botIds[0]);
  const off = done && bot && !source.botIds.includes(bot.id) ? bot : undefined;
  const turnOn = useSave((botId: string) =>
    api.tools.setBot({ id: source?.id ?? "", botId, on: true }),
  );
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <AppLogo id={app.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">{app.name}</span>
          <span className="block text-body-sm text-ink-secondary">
            {off
              ? `Connected, but switched off for ${off.name}.`
              : done
                ? "Signed in. Your bots can try it now."
                : app.about}
          </span>
        </span>
        {off ? (
          <Button size="sm" disabled={turnOn.isPending} onClick={() => turnOn.mutate(off.id)}>
            Turn on
          </Button>
        ) : done ? (
          <Check aria-label="Connected" className="size-4 shrink-0 text-success" />
        ) : steps ? null : (
          <Button
            size="sm"
            variant={waiting ? "secondary" : "default"}
            aria-label={waiting ? `Stop connecting ${app.name}` : `Connect ${app.name}`}
            disabled={state === "busy"}
            onClick={() => (waiting ? cancel() : void start())}
          >
            {state === "busy" ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : waiting ? (
              "Cancel"
            ) : (
              "Connect"
            )}
          </Button>
        )}
      </span>
      {done ? null : waiting && url ? (
        <span role="status" className="mt-2.5 block text-body-sm text-ink-secondary">
          {waitingText(app, tooLittle)}{" "}
          <a href={url} target="_blank" rel="noreferrer">
            Open the page again
          </a>
        </span>
      ) : steps ? (
        <span role="status" className="mt-2.5 block text-body-sm text-ink-secondary">
          This one takes a few steps. You find them in Settings, Connectors.
        </span>
      ) : null}
      {problem ? (
        <span role="alert" className="mt-2.5 block text-body-sm text-danger">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

import { COMPOSIO, COMPOSIO_APPS } from "@rightthere/server/app-catalog";
import { Check, LoaderCircle } from "lucide-react";
import { api, useBots, useSave, useThreads } from "../lib/api.ts";
import { useConnect, WAITING_TEXT } from "../settings/connect.ts";
import { useOpenThreadId } from "../shell/route.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";

/** Whether a link such as `#connect-composio` is a bot's offer. Messages from before name an app. */
export const offersConnect = (href: string): boolean =>
  href === `#connect-${COMPOSIO.id}` ||
  COMPOSIO_APPS.some(
    ({ slug, logo }) => href === `#connect-${slug}` || href === `#connect-${logo}`,
  );

/**
 * A bot can only put this card into the chat. The owner presses the button. Only elements that may
 * stand inside a paragraph, because the link that it replaces does.
 */
export function ConnectCard() {
  const { source, state, url, problem, start, cancel } = useConnect();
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
        <AppLogo id={COMPOSIO.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">{COMPOSIO.name}</span>
          <span className="block text-body-sm text-ink-secondary">
            {off
              ? `Connected, but switched off for ${off.name}.`
              : done
                ? "Signed in. Your bots can try it now."
                : COMPOSIO.about}
          </span>
        </span>
        {off ? (
          <Button size="sm" disabled={turnOn.isPending} onClick={() => turnOn.mutate(off.id)}>
            Turn on
          </Button>
        ) : done ? (
          <Check aria-label="Connected" className="size-4 shrink-0 text-success" />
        ) : (
          <Button
            size="sm"
            variant={waiting ? "secondary" : "default"}
            aria-label={waiting ? "Stop connecting Composio" : "Connect Composio"}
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
          {WAITING_TEXT}{" "}
          <a href={url} target="_blank" rel="noreferrer">
            Open the page again
          </a>
        </span>
      ) : (
        <span className="mt-2.5 block text-body-sm text-ink-secondary">{COMPOSIO.help}</span>
      )}
      {problem ? (
        <span role="alert" className="mt-2.5 block text-body-sm text-danger">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

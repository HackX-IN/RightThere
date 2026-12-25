import { APPS, type CatalogApp } from "@rightthere/server/app-catalog";
import { Check, LoaderCircle } from "lucide-react";
import { useConnect, waitingText } from "../settings/connect.ts";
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
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <AppLogo id={app.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">{app.name}</span>
          <span className="block text-body-sm text-ink-secondary">
            {done ? "Connected. Your bots can use it now." : app.about}
          </span>
        </span>
        {done ? (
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

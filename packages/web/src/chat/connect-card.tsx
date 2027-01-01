import { COMPOSIO, COMPOSIO_APPS, isComposio } from "@rightthere/server/app-catalog";
import { useQuery } from "@tanstack/react-query";
import { Check, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api, errorText, useBots, useSave, useThreads, useTools } from "../lib/api.ts";
import { useBotAccount } from "../settings/bot-account.ts";
import { useAccounts } from "../settings/composio.tsx";
import { openLater, useConnect, WAITING_TEXT } from "../settings/connect.ts";
import { useMacAccess } from "../settings/mac-access.tsx";
import { useOpenThreadId } from "../shell/route.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";

type Offer =
  | { kind: "composio"; app?: (typeof COMPOSIO_APPS)[number] }
  | { kind: "account"; app: (typeof COMPOSIO_APPS)[number] }
  | { kind: "meeting" }
  | { kind: "mac" };

/**
 * What a bot's link such as `#connect-gmail` or `#setup-meet` offers. Only these few exact links
 * make a card, and the card only ever shows our own words.
 */
export function offerOf(href: string): Offer | undefined {
  if (href === "#allow-mac") return { kind: "mac" };
  if (href === "#setup-meet") return { kind: "meeting" };
  if (href === `#connect-${COMPOSIO.id}`) return { kind: "composio" };
  const chosen = COMPOSIO_APPS.find(({ slug }) => href === `#account-${slug}`);
  if (chosen) return { kind: "account", app: chosen };
  const app = COMPOSIO_APPS.find(
    ({ slug, logo }) => href === `#connect-${slug}` || href === `#connect-${logo}`,
  );
  return app && { kind: "composio", app };
}

export function OfferCard({ offer }: { offer: Offer }) {
  if (offer.kind === "account") return <AccountCard app={offer.app} />;
  if (offer.kind === "mac") return <MacCard />;
  return offer.kind === "meeting" ? <MeetingSignInCard /> : <ConnectCard app={offer.app} />;
}

const MAC_NAMES = {
  microphone: "the microphone",
  accessibility: "using your programs",
  screen: "seeing your screen",
} as const;

/** What macOS still has to allow, one after the other, without a visit to the settings. */
function MacCard() {
  const { access, ask } = useMacAccess();
  const missing = access && (["accessibility", "screen"] as const).find((kind) => !access[kind]);
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium text-ink">
            {missing ? `Allow ${MAC_NAMES[missing]}` : "Your Mac allows this"}
          </span>
          <span className="block text-body-sm text-ink-secondary">
            {missing
              ? "Switch RightThere on in the window that opens. You do this once."
              : access
                ? "Ready. Ask me again."
                : "Open RightThere on the Mac itself to allow it."}
          </span>
        </span>
        {missing ? (
          <Button size="sm" disabled={ask.isPending} onClick={() => ask.mutate(missing)}>
            Allow
          </Button>
        ) : access ? (
          <Check aria-label="Allowed" className="size-4 shrink-0 text-success" />
        ) : null}
      </span>
    </span>
  );
}

/** Adds the Google account that the bots join meetings with, without a visit to the settings. */
function MeetingSignInCard() {
  const account = useBotAccount();
  const signIn = useSave(() => api.meetings.signIn());
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <AppLogo id="meet" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">Your bot's account</span>
          <span className="block text-body-sm text-ink-secondary">
            {account?.added
              ? "Ready. Ask me to join again."
              : account?.signingIn
                ? "Sign in in the Chrome window, then close that window."
                : "One spare Google account, for Google Meet."}
          </span>
        </span>
        {account?.added ? (
          <Check aria-label="Ready" className="size-4 shrink-0 text-success" />
        ) : (
          <Button
            size="sm"
            aria-label="Add your bot's account"
            tip={false}
            disabled={account?.signingIn || signIn.isPending}
            onClick={() => signIn.mutate(undefined)}
          >
            {account?.signingIn ? "Waiting…" : "Add account"}
          </Button>
        )}
      </span>
      {signIn.isError ? (
        <span role="alert" className="mt-2.5 block text-body-sm text-danger">
          {errorText(signIn.error, "It did not open. Try again.")}
        </span>
      ) : null}
    </span>
  );
}

/**
 * A bot can only put this card into the chat. The owner presses the button. Only elements that may
 * stand inside a paragraph, because the link that it replaces does.
 */
function ConnectCard({ app }: { app?: (typeof COMPOSIO_APPS)[number] | undefined }) {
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
  if (app && done && !off) return <AddAppCard app={app} sourceId={source.id} />;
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

function AddAppCard({ app, sourceId }: { app: (typeof COMPOSIO_APPS)[number]; sourceId: string }) {
  const accounts = useAccounts(sourceId).data?.[app.slug] ?? [];
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const add = async () => {
    const tab = openLater();
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await api.tools.composioAdd({ id: sourceId, app: app.slug });
      setPage(url);
      tab.open(url);
    } catch (error) {
      tab.close();
      setProblem(errorText(error, "It did not connect. Try again."));
    }
    setBusy(false);
  };
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <AppLogo id={app.logo} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">{app.name}</span>
          <span className="block truncate text-body-sm text-ink-secondary">
            {accounts.length > 0
              ? `Connected${accounts[0]?.name ? `: ${accounts.map(({ name }) => name).join(", ")}` : ""}`
              : "Allow access once, in your browser."}
          </span>
        </span>
        <Button
          size="sm"
          variant={accounts.length ? "secondary" : "default"}
          aria-label={accounts.length ? `Add another ${app.name} account` : `Connect ${app.name}`}
          tip={false}
          disabled={busy}
          onClick={() => void add()}
        >
          {busy ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : accounts.length ? (
            "Add account"
          ) : (
            "Connect"
          )}
        </Button>
      </span>
      {page ? (
        <span className="mt-2.5 block text-body-sm text-ink-secondary">
          <a href={page} target="_blank" rel="noreferrer">
            Open the page again
          </a>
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

/** Which of the owner's accounts to use: for this task, or from now on. */
function AccountCard({ app }: { app: (typeof COMPOSIO_APPS)[number] }) {
  const source = useTools().data?.find(isComposio);
  const accounts = useAccounts(source?.id).data?.[app.slug];
  const usual = useQuery({
    queryKey: ["composio-usual"],
    queryFn: () => api.tools.composioUsual(),
  });
  const threadId = useOpenThreadId();
  const [picked, setPicked] = useState<string>();
  const choose = useSave(
    async ({ id, label, always }: { id: string; label: string; always: boolean }) => {
      if (!threadId) return;
      // The address is what the owner knows it by; the model needs the identifier.
      const account = label ? `${label} (${id})` : id;
      if (always) await api.tools.composioUse({ app: app.slug, account: id });
      await api.messages.send({
        threadId,
        text: always
          ? `Always use ${account} for ${app.name}. Go on.`
          : `Use ${account} for ${app.name} this time. Go on.`,
      });
      setPicked(id);
    },
  );
  return (
    <span className="connect-card">
      <span className="flex items-center gap-3">
        <AppLogo id={app.logo} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink">
            Which {app.name} account?
          </span>
          <span className="block text-body-sm text-ink-secondary">
            {accounts ? "Pick one, once or every time." : "Looking up your accounts…"}
          </span>
        </span>
      </span>
      {accounts?.map(({ id, name }) => (
        <span key={id} className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="w-full truncate text-body-sm text-ink">{name || id}</span>
          {picked === id || usual.data?.[app.slug] === id ? (
            <span className="flex items-center gap-1 text-label text-ink-tertiary">
              <Check aria-hidden="true" className="size-3.5 text-success" />
              {usual.data?.[app.slug] === id ? "Always used" : "Chosen"}
            </span>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Use ${name || id} just once`}
            tip={false}
            disabled={choose.isPending}
            onClick={() => choose.mutate({ id, label: name, always: false })}
          >
            Just once
          </Button>
          <Button
            size="sm"
            aria-label={`Always use ${name || id}`}
            tip={false}
            disabled={choose.isPending}
            onClick={() => choose.mutate({ id, label: name, always: true })}
          >
            Always
          </Button>
        </span>
      ))}
      {choose.isError ? (
        <span role="alert" className="mt-2.5 block text-body-sm text-danger">
          {errorText(choose.error, "Could not choose it.")}
        </span>
      ) : null}
    </span>
  );
}

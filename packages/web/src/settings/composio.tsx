import { COMPOSIO, COMPOSIO_APPS } from "@rightthere/server/app-catalog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, LoaderCircle, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText, type ToolSource } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { ConfirmInline } from "../ui/confirm-inline.tsx";
import { openLater, useWatch } from "./connect.ts";

const DASHBOARD = "https://dashboard.composio.dev";
const FIRST = ["gmail", "calendar", "drive", "slack", "notion", "github", "linear", "clickup"];

type App = (typeof COMPOSIO_APPS)[number];
/** How many accounts a card shows before the rest are folded away. */
const SHOWN = 2;

/** The connected accounts, asked for when the page opens and when the owner comes back to it. */
export function useAccounts(sourceId: string | undefined) {
  return useQuery({
    queryKey: ["composio-accounts", sourceId],
    queryFn: () => api.tools.composioAccounts({ id: sourceId ?? "" }),
    enabled: sourceId !== undefined,
    staleTime: 30_000,
    // Kept while the app is open, so that the page is filled as soon as it is opened again.
    gcTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: "always",
    retry: false,
  });
}

/** Before Composio is connected: what it is for, and one button. */
export function ComposioWelcome({ busy, onConnect }: { busy: boolean; onConnect: () => void }) {
  return (
    <section className="settings-card flex flex-col items-center gap-4 rounded-2xl bg-menu px-6 py-10 text-center">
      <span aria-hidden="true" className="flex flex-wrap justify-center gap-2.5">
        {FIRST.map((id) => (
          <AppLogo key={id} id={id} />
        ))}
      </span>
      <div className="space-y-1.5">
        <h3 className="text-subtitle font-medium">Connect your apps with Composio</h3>
        <p className="mx-auto max-w-md text-body-sm text-pretty text-ink-secondary">
          Sign in once, then choose Gmail, Slack, Notion and hundreds more. A free account is enough
          to start.
        </p>
      </div>
      <Button disabled={busy} aria-label="Connect Composio" tip={false} onClick={onConnect}>
        {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : "Connect Composio"}
      </Button>
      <p className="max-w-md text-caption text-pretty text-ink-secondary">{COMPOSIO.help}</p>
    </section>
  );
}

/** The apps to connect through Composio, once it is signed in. Each can have several accounts. */
export function ComposioApps({
  source,
  words,
  onManage,
}: {
  source: ToolSource;
  words: string;
  onManage: () => void;
}) {
  const accounts = useAccounts(source.id);
  // The connected ones first: they are what the bots can use now.
  const shown = COMPOSIO_APPS.filter(({ name }) => name.toLowerCase().includes(words)).toSorted(
    (a, b) => Number(!accounts.data?.[a.slug]?.length) - Number(!accounts.data?.[b.slug]?.length),
  );
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between gap-3 px-4">
        <h3 className="text-body-sm font-medium">Apps through Composio</h3>
        <Button variant="secondary" size="sm" onClick={onManage}>
          Manage Composio
        </Button>
      </div>
      {accounts.isError ? (
        <div className="mb-2.5 flex flex-wrap items-center gap-3 px-4">
          <p role="alert" className="text-body-sm text-danger">
            {errorText(accounts.error, "Could not ask Composio which accounts are connected.")}
          </p>
          <SignInAgain sourceId={source.id} />
        </div>
      ) : null}
      <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        {shown.map((app) => (
          <AppCard
            key={app.slug}
            app={app}
            sourceId={source.id}
            accounts={accounts.data?.[app.slug] ?? []}
            checking={accounts.isPending}
          />
        ))}
      </ul>
      <p className="mt-3 px-4 text-body-sm text-ink-secondary">
        <a
          className="inline-flex items-center gap-1 underline underline-offset-2"
          href={DASHBOARD}
          target="_blank"
          rel="noreferrer"
        >
          All apps on Composio
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      </p>
    </section>
  );
}

function SignInAgain({ sourceId }: { sourceId: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const start = async () => {
    const tab = openLater();
    setProblem(null);
    try {
      const { url } = await api.tools.signIn({ id: sourceId, origin: location.origin });
      if (url) tab.open(url);
      else tab.close();
    } catch (error) {
      tab.close();
      setProblem(errorText(error, "It did not open. Try again."));
    }
  };
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => void start()}>
        Sign in again
      </Button>
      {problem ? (
        <span role="alert" className="text-body-sm text-danger">
          {problem}
        </span>
      ) : null}
    </>
  );
}

function AppCard({
  app,
  sourceId,
  accounts,
  checking,
}: {
  app: App;
  sourceId: string;
  accounts: { id: string; name: string }[];
  /** Not heard yet: offering to connect could be wrong. */
  checking: boolean;
}) {
  const queries = useQueryClient();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // How many accounts there were when the sign-in page opened.
  const before = useRef(0);
  const waiting = page !== null && accounts.length <= before.current;
  useWatch(waiting, "composio-accounts");
  useEffect(() => {
    if (page && !waiting) setPage(null);
  }, [page, waiting]);

  const run = async (work: () => Promise<void>) => {
    setProblem(null);
    setBusy(true);
    try {
      await work();
    } catch (error) {
      setProblem(errorText(error, "That did not work. Try again."));
    }
    setBusy(false);
  };
  const add = () => {
    const tab = openLater();
    before.current = accounts.length;
    void run(async () => {
      try {
        const { url } = await api.tools.composioAdd({ id: sourceId, app: app.slug });
        setPage(url);
        tab.open(url);
      } catch (error) {
        tab.close();
        throw error;
      }
    });
  };
  const remove = (accountId: string) =>
    run(async () => {
      await api.tools.composioRemove({ id: sourceId, app: app.slug, accountId });
      setRemoving(null);
      await queries.invalidateQueries({ queryKey: ["composio-accounts"] });
    });

  return (
    <li className="settings-card flex flex-col gap-2.5 rounded-xl bg-menu p-3.5">
      <span className="flex items-center gap-2.5">
        <AppLogo id={app.logo} />
        <span className="min-w-0 flex-1 text-body-sm font-medium text-balance">{app.name}</span>
      </span>
      {accounts.length > 0 ? (
        <ul className="space-y-1">
          {(all ? accounts : accounts.slice(0, SHOWN)).map((account, index) => {
            const name = account.name || `Account ${index + 1}`;
            return (
              <li key={account.id} className="flex items-center gap-1.5 text-body-sm">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-success" />
                <span className="min-w-0 flex-1 truncate text-ink-secondary">{name}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Disconnect ${name} from ${app.name}`}
                  onClick={() => setRemoving(account.id)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
          {accounts.length > SHOWN ? (
            <li>
              <button
                type="button"
                aria-expanded={all}
                onClick={() => setAll(!all)}
                className="rounded-md px-1 text-body-sm text-ink-secondary underline underline-offset-2 outline-none hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
              >
                {all ? "Show less" : `Show ${accounts.length - SHOWN} more`}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="text-caption text-pretty text-ink-secondary">{app.about}</p>
      )}
      <div className="mt-auto">
        <ConfirmInline
          asking={removing !== null}
          question="Disconnect this account?"
          description="Your bots lose access to it in Composio."
          confirmLabel="Disconnect"
          busy={busy}
          onConfirm={() => void (removing && remove(removing))}
          onCancel={() => setRemoving(null)}
        >
          <Button
            variant="secondary"
            size="sm"
            className="mt-auto"
            aria-label={accounts.length ? `Add another ${app.name} account` : `Connect ${app.name}`}
            tip={false}
            disabled={busy || checking}
            onClick={add}
          >
            {busy ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : accounts.length ? (
              <>
                <Plus aria-hidden="true" /> Add account
              </>
            ) : checking ? (
              "Checking…"
            ) : (
              "Connect"
            )}
          </Button>
        </ConfirmInline>
      </div>
      {page ? (
        <a
          className="text-body-sm underline underline-offset-2"
          href={page}
          target="_blank"
          rel="noreferrer"
        >
          Open the page again
        </a>
      ) : null}
      {problem ? (
        <p role="alert" className="text-body-sm text-danger">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

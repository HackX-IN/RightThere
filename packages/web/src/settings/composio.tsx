import { COMPOSIO, COMPOSIO_APPS } from "@rightthere/server/app-catalog";
import { Check, ExternalLink, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorText, type ToolSource } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";
import { AppLogo } from "../ui/app-logo.tsx";
import { Button } from "../ui/button.tsx";
import { FormLink } from "../ui/form.tsx";

const DASHBOARD = "https://dashboard.composio.dev";
const FIRST = ["gmail", "calendar", "drive", "slack", "notion", "github", "linear", "clickup"];
/** What was seen connected, so that the page does not ask Composio about every app each time. */
const REMEMBERED = "composio-connected";

const remembered = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(REMEMBERED) ?? "[]");
    return Array.isArray(saved) ? saved.filter((one) => typeof one === "string") : [];
  } catch {
    return [];
  }
};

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

/** The apps to connect through Composio, once it is signed in. */
export function ComposioApps({
  source,
  words,
  onManage,
}: {
  source: ToolSource;
  words: string;
  onManage: () => void;
}) {
  const [connected, setConnected] = useState(remembered);
  const [waiting, setWaiting] = useState<{ slug: string; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const ask = useCallback(
    async (slug: (typeof COMPOSIO_APPS)[number]["slug"]) => {
      const answer = await api.tools.connectComposio({ id: source.id, app: slug });
      if (answer.state === "sign_in") setWaiting({ slug, url: answer.url });
      else if (answer.state === "connected") {
        setWaiting(null);
        setConnected((all) => {
          const next = [...new Set([...all, slug])];
          localStorage.setItem(REMEMBERED, JSON.stringify(next));
          return next;
        });
      }
      return answer;
    },
    [source.id],
  );

  // Coming back from the browser is the moment to look again.
  useEffect(() => {
    const app = COMPOSIO_APPS.find(({ slug }) => slug === waiting?.slug);
    if (!app) return;
    const look = () => void ask(app.slug).catch(() => undefined);
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, [waiting?.slug, ask]);

  const connect = async (slug: (typeof COMPOSIO_APPS)[number]["slug"]) => {
    setProblem(null);
    setBusy(slug);
    // A browser lets a page open a tab only while the press is still fresh.
    const tab = desktop ? null : window.open("", "_blank");
    let used = false;
    try {
      const answer = await ask(slug);
      if (answer.state === "sign_in") {
        used = true;
        if (tab) {
          tab.opener = null;
          tab.location.href = answer.url;
        } else window.open(answer.url, "_blank", "noreferrer");
      } else if (answer.state === "unknown") {
        setProblem("Composio did not say. Connect it on Composio's page.");
      }
    } catch (error) {
      setProblem(errorText(error, "It did not connect. Try again."));
    }
    if (!used) tab?.close();
    setBusy(null);
  };

  const shown = COMPOSIO_APPS.filter(({ name }) => name.toLowerCase().includes(words));
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between gap-3 px-4">
        <h3 className="text-body-sm font-medium">Apps through Composio</h3>
        <Button variant="secondary" size="sm" onClick={onManage}>
          Manage Composio
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="mb-2.5 px-4 text-body-sm text-danger">
          {problem}
        </p>
      ) : null}
      <ul className="grid grid-cols-3 gap-2.5 lg:grid-cols-4">
        {shown.map(({ slug, name, logo }) => (
          <li
            key={slug}
            className="settings-card flex flex-col items-center gap-2.5 rounded-xl bg-menu px-3 py-4 text-center"
          >
            <AppLogo id={logo} />
            <span className="text-body-sm font-medium text-balance">{name}</span>
            {connected.includes(slug) ? (
              <span className="mt-auto flex h-7 items-center gap-1 text-body-sm text-success">
                <Check aria-hidden="true" className="size-4" /> Connected
              </span>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className="mt-auto"
                aria-label={`Connect ${name}`}
                tip={false}
                disabled={busy === slug}
                onClick={() => void connect(slug)}
              >
                {busy === slug ? (
                  <LoaderCircle aria-hidden="true" className="animate-spin" />
                ) : waiting?.slug === slug ? (
                  "Again"
                ) : (
                  "Connect"
                )}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {waiting ? (
        <p role="status" className="mt-2.5 px-4 text-body-sm">
          Allow access in your browser, then come back.{" "}
          <FormLink href={waiting.url}>Open the page again</FormLink>
        </p>
      ) : null}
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

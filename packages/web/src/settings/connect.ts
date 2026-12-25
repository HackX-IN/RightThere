import type { CatalogApp } from "@rightthere/server/app-catalog";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText, useTools } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";

const LOOK_AGAIN_MS = 8000;
/** After this the owner has gone on to something else. */
const GIVE_UP_MS = 10 * 60_000;

/** The source that an app is connected as, when its tools are known. */
export function useConnected(app: CatalogApp) {
  const sources = useTools();
  return sources.data?.find(
    ({ kind, target, tools }) =>
      tools.length > 0 && (kind === "claude" ? target === app.id : target === app.address),
  );
}

/**
 * Connects an app with one press. When the owner still has to sign in, the page opens in their
 * browser and this finishes by itself once they are back.
 */
export function useConnect(app: CatalogApp) {
  const queries = useQueryClient();
  const source = useConnected(app);
  const [state, setState] = useState<"idle" | "busy" | "waiting" | "unavailable">("idle");
  const [tooLittle, setTooLittle] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asking = useRef(false);

  const ask = useCallback(
    async (open?: (url: string) => void) => {
      if (asking.current) return;
      asking.current = true;
      try {
        const result = await api.tools.connect({ app: app.id, origin: location.origin });
        if (result.state === "sign_in") {
          setTooLittle(result.tooLittle === true);
          setUrl(result.url);
          setState("waiting");
          open?.(result.url);
        } else {
          setState(result.state === "connected" ? "idle" : "unavailable");
          await queries.invalidateQueries({ queryKey: ["tools"] });
        }
      } finally {
        asking.current = false;
      }
    },
    [app.id, queries],
  );

  const start = async () => {
    setProblem(null);
    setState("busy");
    // A browser lets a page open a tab only while the press is still fresh.
    const tab = desktop ? null : window.open("", "_blank");
    let used = false;
    try {
      await ask((next) => {
        used = true;
        if (tab) {
          tab.opener = null;
          tab.location.href = next;
        } else window.open(next, "_blank", "noreferrer");
      });
    } catch (error) {
      setProblem(errorText(error, `Could not connect ${app.name}.`));
      setState("idle");
    }
    if (!used) tab?.close();
  };

  const viaClaude = app.access === "claude";
  useEffect(() => {
    if (state !== "waiting") return;
    // Any other app tells the server itself when the owner has signed in.
    const look = () => viaClaude && void ask().catch(() => undefined);
    const every = setInterval(look, LOOK_AGAIN_MS);
    const end = setTimeout(() => setState("idle"), GIVE_UP_MS);
    addEventListener("focus", look);
    return () => {
      clearInterval(every);
      clearTimeout(end);
      removeEventListener("focus", look);
    };
  }, [state, viaClaude, ask]);

  const connected = source !== undefined && !(state === "waiting" && viaClaude);
  return {
    source,
    state: connected && state === "waiting" ? ("idle" as const) : state,
    tooLittle,
    url,
    problem,
    start,
    cancel: () => setState("idle"),
  };
}

/** What the owner does in the page that just opened. */
export function waitingText(app: CatalogApp, tooLittle: boolean): string {
  if (app.access !== "claude")
    return `Sign in to ${app.name} in your browser. This finishes by itself.`;
  return tooLittle
    ? `${app.name} is connected in Claude, but without all permissions. Disconnect it there, connect it again and leave every box ticked.`
    : `In Claude, press Connect next to ${app.name}. This finishes by itself.`;
}

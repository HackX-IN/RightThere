import { COMPOSIO, isComposio } from "@rightthere/server/app-catalog";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, errorText, useTools } from "../lib/api.ts";
import { desktop } from "../lib/desktop.ts";

/** After this the owner has gone on to something else. */
const GIVE_UP_MS = 10 * 60_000;

/**
 * A browser lets a page open a tab only while the press is still fresh, so the tab is opened first
 * and sent on once the address is known. The desktop app hands every link to the owner's browser.
 */
export function openLater() {
  const tab = desktop ? null : window.open("", "_blank");
  return {
    open(url: string) {
      if (!tab) window.open(url, "_blank", "noreferrer");
      else {
        tab.opener = null;
        tab.location.href = url;
      }
    },
    close: () => tab?.close(),
  };
}

/** Asks again every few seconds while a sign-in is open somewhere else. */
export function useWatch(active: boolean, key: string) {
  const queries = useQueryClient();
  useEffect(() => {
    if (!active) return;
    const again = setInterval(() => void queries.invalidateQueries({ queryKey: [key] }), 2000);
    const end = setTimeout(() => clearInterval(again), GIVE_UP_MS);
    return () => {
      clearInterval(again);
      clearTimeout(end);
    };
  }, [active, key, queries]);
}

/** Composio's connection, once its tools are known. */
export function useComposio() {
  return useTools().data?.find((source) => isComposio(source) && source.tools.length > 0);
}

/**
 * Connects Composio with one press. The sign-in page opens in the owner's browser, and the server
 * is told by itself once they are back.
 */
export function useConnect() {
  const queries = useQueryClient();
  const source = useComposio();
  const [state, setState] = useState<"idle" | "busy" | "waiting">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    setProblem(null);
    setState("busy");
    const tab = openLater();
    try {
      const result = await api.tools.connect({ origin: location.origin });
      if (result.state === "sign_in") {
        setUrl(result.url);
        setState("waiting");
        tab.open(result.url);
        return;
      }
      setState("idle");
      await queries.invalidateQueries({ queryKey: ["tools"] });
    } catch (error) {
      setProblem(errorText(error, `Could not connect ${COMPOSIO.name}.`));
      setState("idle");
    }
    tab.close();
  };

  useWatch(state === "waiting" && !source, "tools");

  useEffect(() => {
    if (state !== "waiting") return;
    const end = setTimeout(() => setState("idle"), GIVE_UP_MS);
    return () => clearTimeout(end);
  }, [state]);

  return {
    source,
    state: source && state === "waiting" ? ("idle" as const) : state,
    url,
    problem,
    start,
    cancel: () => setState("idle"),
  };
}

export const WAITING_TEXT = `Sign in to ${COMPOSIO.name} in your browser. This finishes by itself.`;

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../lib/api.ts";

export type WorkStep = Awaited<ReturnType<typeof api.work.list>>[number];

export const useWork = (threadId: string) =>
  useQuery({
    queryKey: ["work", threadId],
    queryFn: () => api.work.list({ threadId }),
    enabled: threadId !== "",
  });

const SHOW = "show-browser";

/** Opens a bot's browser beside its chat, from anywhere in the app. */
export function showBrowser(botId: string): void {
  dispatchEvent(new CustomEvent(SHOW, { detail: botId }));
}

export function useShowBrowser(show: (botId: string) => void): void {
  useEffect(() => {
    const listen = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string") show(event.detail);
    };
    addEventListener(SHOW, listen);
    return () => removeEventListener(SHOW, listen);
  }, [show]);
}

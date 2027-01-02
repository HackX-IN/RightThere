import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import type { router } from "@rightthere/server";
import {
  focusManager,
  QueryClient,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import { desktop } from "./desktop.ts";

type Api = RouterClient<typeof router>;
export type Bot = Awaited<ReturnType<Api["bots"]["list"]>>[number];
export type Question = Awaited<ReturnType<Api["questions"]["list"]>>[number];
export type Thread = Awaited<ReturnType<Api["threads"]["list"]>>[number];
export type Message = Awaited<ReturnType<Api["messages"]["list"]>>["messages"][number];
export type Memory = Awaited<ReturnType<Api["memories"]["list"]>>[number];
export type Skill = Awaited<ReturnType<Api["skills"]["list"]>>[number];
export type SkillDraft = Awaited<ReturnType<Api["skills"]["drafts"]>>[number];
export type Artifact = Awaited<ReturnType<Api["artifacts"]["list"]>>[number];
export type ToolSource = Awaited<ReturnType<Api["tools"]["list"]>>[number];
export type Meeting = Awaited<ReturnType<Api["meetings"]["list"]>>[number];
export type EngineInfo = Awaited<ReturnType<Api["engines"]["status"]>>[number];

const KEY = "access-key";

// The desktop app keeps the key itself, so there it only stays in memory.
let desktopKey: string | null = null;

export const accessKey = {
  get: () => (desktop ? desktopKey : localStorage.getItem(KEY)),
  set: (value: string) => {
    if (desktop) desktopKey = value;
    else localStorage.setItem(KEY, value);
  },
  clear: () => {
    if (desktop) desktopKey = null;
    else localStorage.removeItem(KEY);
  },
};

export const api: Api = createORPCClient(
  new RPCLink({
    url: () => `${location.origin}/rpc`,
    headers: () => ({ authorization: `Bearer ${accessKey.get() ?? ""}` }),
  }),
);

// The library only watches whether the page is hidden. The desktop app stays in sight while the
// owner signs in somewhere else, so coming back to its window counts too.
focusManager.setEventListener((setFocused) => {
  const seen = () => setFocused(document.visibilityState !== "hidden");
  const back = () => {
    // Told twice, so that it counts as a change even when the page was never hidden.
    setFocused(false);
    seen();
  };
  addEventListener("visibilitychange", seen);
  addEventListener("focus", back);
  return () => {
    removeEventListener("visibilitychange", seen);
    removeEventListener("focus", back);
  };
});

export const queryClient = new QueryClient({
  defaultOptions: {
    // The server is mostly this same computer, so a lost internet connection stops nothing.
    mutations: { networkMode: "always" },
    queries: {
      networkMode: "always",
      staleTime: Number.POSITIVE_INFINITY,
      // An answer from the server, such as "not found", stays the same. Only a lost one is retried.
      retry: (count, error) => !(error instanceof ORPCError) && count < 2,
    },
  },
});

export function isSignedOut(error: unknown): boolean {
  return error instanceof ORPCError && error.status === 401;
}

/** Messages from our own server are written for the owner. Anything else gets the fallback. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof ORPCError && error.code === "CONFLICT" ? error.message : fallback;
}

export const useBots = () => useQuery({ queryKey: ["bots"], queryFn: () => api.bots.list() });
export const useThreads = () =>
  useQuery({ queryKey: ["threads"], queryFn: () => api.threads.list() });
export const useSkills = () => useQuery({ queryKey: ["skills"], queryFn: () => api.skills.list() });
/** Skills that bots suggest. The owner has not saved them, so no bot follows them. */
export const useSkillDrafts = () =>
  useQuery({ queryKey: ["skill-drafts"], queryFn: () => api.skills.drafts() });
export const enginesNow = queryOptions({
  queryKey: ["engines"],
  queryFn: () => api.engines.status(),
  staleTime: 60_000,
  // A plan is signed in to outside the app.
  refetchOnWindowFocus: "always",
});
export const useEngines = () => useQuery(enginesNow);
export const modelsOf = (engine: string) =>
  queryOptions({
    queryKey: ["models", engine],
    queryFn: () => api.engines.models({ engine }),
    // A plan or a CLI update can bring new models at any time. Asking uses up nothing.
    staleTime: 30_000,
    refetchInterval: 300_000,
    retry: false,
  });
export const useModels = (engine: string) => useQuery(modelsOf(engine));
/** What every connected provider offers right now. */
export function useConnectedModels() {
  const engines = useEngines().data?.filter(({ state }) => state === "ready") ?? [];
  return useQueries({
    queries: engines.map(({ engine }) => modelsOf(engine)),
    combine: (lists) =>
      lists.flatMap(({ data, isPending, isError }, at) => {
        const engine = engines[at]?.engine;
        return engine ? [{ engine, data, isPending, isError }] : [];
      }),
  });
}
export const useTools = () => useQuery({ queryKey: ["tools"], queryFn: () => api.tools.list() });
export const useMemories = (botId: string) =>
  useQuery({ queryKey: ["memories", botId], queryFn: () => api.memories.list({ botId }) });
export const useArtifacts = (threadId: string) =>
  useQuery({ queryKey: ["artifacts", threadId], queryFn: () => api.artifacts.list({ threadId }) });

/** The bot that has the mouse and the keyboard right now. */
export const useControl = () =>
  useQuery({ queryKey: ["control"], queryFn: () => api.control.state() });
/** What running tools want to know from the owner, in every chat. */
export const useQuestions = () =>
  useQuery({ queryKey: ["questions"], queryFn: () => api.questions.list() });
export const useVoice = () => useQuery({ queryKey: ["voice"], queryFn: () => api.voice.state() });
export const useMeetings = () =>
  useQuery({ queryKey: ["meetings"], queryFn: () => api.meetings.list() });
export const isLive = ({ status }: Meeting) =>
  status === "joining" || status === "waiting" || status === "live";

/** Runs a change, then loads what it may have altered again. */
export function useSave<Input, Output>(
  save: (input: Input) => Promise<Output>,
  onSaved?: (output: Output) => void,
) {
  return useMutation({
    mutationFn: save,
    onSuccess: async (output) => {
      // Asking the providers again starts programs and uses the network, so that is done on request.
      await queryClient.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] !== "engines" && queryKey[0] !== "models",
      });
      onSaved?.(output);
    },
  });
}

import { useQuery } from "@tanstack/react-query";
import { queryClient, useSave } from "../lib/api.ts";
import { type Choices, desktop } from "../lib/desktop.ts";

/** What the owner chose for the desktop app. In a browser there is nothing to choose. */
export function useChoices() {
  const choices = useQuery({
    queryKey: ["choices"],
    queryFn: async () => (await desktop?.choices()) ?? null,
    enabled: desktop !== undefined,
  });
  const choose = useSave(
    async (change: Partial<Omit<Choices, "canLogin" | "store" | "talkTaken">>) => {
      queryClient.setQueryData(["choices"], await desktop?.choices(change));
    },
  );
  return { own: choices.data, choose };
}

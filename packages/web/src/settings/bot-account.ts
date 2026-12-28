import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";

/** The one account that the bots join meetings with. */
export function useBotAccount() {
  return useQuery({
    queryKey: ["meeting-account"],
    queryFn: () => api.meetings.account(),
    refetchOnWindowFocus: "always",
    // The owner is in another window while they sign in.
    refetchInterval: (query) => (query.state.data?.signingIn ? 2000 : false),
  }).data;
}

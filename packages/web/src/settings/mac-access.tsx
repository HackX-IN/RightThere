import { useQuery } from "@tanstack/react-query";
import { Accessibility, Check, Mic, ScreenShare } from "lucide-react";
import type { ReactNode } from "react";
import { queryClient, useSave } from "../lib/api.ts";
import { desktop, type MacAccess } from "../lib/desktop.ts";
import { Button } from "../ui/button.tsx";
import { SettingsGroup, SettingsRow } from "./rows.tsx";

/** While something is missing the owner is likely in System Settings, and the row should follow. */
const LOOK_MS = 1_500;

export const isAllAllowed = (access: MacAccess) => Object.values(access).every(Boolean);

/** Undefined in a browser, on Windows and in an older app. */
export function useMacAccess() {
  const access = useQuery({
    queryKey: ["mac-access"],
    queryFn: async () => (await desktop?.macAccess?.()) ?? null,
    enabled: desktop?.macAccess !== undefined && desktop.platform === "darwin",
    refetchInterval: ({ state }) => (state.data && !isAllAllowed(state.data) ? LOOK_MS : false),
    refetchIntervalInBackground: true,
  });
  const ask = useSave(async (kind: keyof MacAccess) => {
    queryClient.setQueryData(["mac-access"], (await desktop?.macAccess?.(kind)) ?? null);
  });
  return { access: access.data ?? undefined, ask };
}

const ROWS: { kind: keyof MacAccess; label: string; why: string; icon: ReactNode }[] = [
  { kind: "microphone", label: "Microphone", why: "To talk with your bots.", icon: <Mic /> },
  {
    kind: "accessibility",
    label: "Use your programs",
    why: "To read windows and press buttons when you ask for it. macOS calls this Accessibility.",
    icon: <Accessibility />,
  },
  {
    kind: "screen",
    label: "See your screen",
    why: "To look at a window you ask about. macOS calls this Screen Recording, and may want to reopen RightThere.",
    icon: <ScreenShare />,
  },
];

/** What macOS has to allow, in one place. Each button opens the right page of System Settings. */
export function MacAccessGroup({ onlyMissing = false }: { onlyMissing?: boolean }) {
  const { access, ask } = useMacAccess();
  if (!access || (onlyMissing && isAllAllowed(access))) return null;
  return (
    <SettingsGroup title="What this Mac allows">
      {ROWS.map(({ kind, label, why, icon }) => (
        <SettingsRow
          key={kind}
          icon={icon}
          label={label}
          description={why}
          control={
            access[kind] ? (
              <span className="flex items-center gap-1.5 text-body-sm text-ink-secondary">
                <Check aria-hidden="true" className="size-4 text-success" /> Allowed
              </span>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Allow: ${label}`}
                tip={false}
                disabled={ask.isPending}
                onClick={() => ask.mutate(kind)}
              >
                Allow
              </Button>
            )
          }
        />
      ))}
    </SettingsGroup>
  );
}

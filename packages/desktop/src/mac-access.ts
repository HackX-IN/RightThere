import { z } from "zod";

/** What macOS lets this app do, as far as the system tells. */
export interface MacAccess {
  microphone: boolean;
  accessibility: boolean;
  screen: boolean;
}

export const macAccessAsk = z.enum(["microphone", "accessibility", "screen"]).optional();

/** The parts of Electron it uses, so that tests can stand in for them. */
export interface AccessParts {
  platform: NodeJS.Platform;
  status: (kind: "microphone" | "screen") => string;
  isTrusted: (ask: boolean) => boolean;
  askMicrophone: () => Promise<boolean>;
  /** Puts this app on the system's list for the screen, where the owner then finds it. */
  askScreen: () => Promise<unknown>;
  openPane: (pane: string) => void;
}

const PANES = {
  microphone: "Privacy_Microphone",
  accessibility: "Privacy_Accessibility",
  screen: "Privacy_ScreenCapture",
} as const;

/**
 * Asks macOS for one permission and opens the page of System Settings where the owner gives it. Only
 * the owner can switch it on there. Without `ask` it only looks, which never shows a question.
 */
export async function macAccess(
  parts: AccessParts,
  ask?: z.infer<typeof macAccessAsk>,
): Promise<MacAccess | null> {
  if (parts.platform !== "darwin") return null;
  const look = (): MacAccess => ({
    microphone: parts.status("microphone") === "granted",
    accessibility: parts.isTrusted(false),
    screen: parts.status("screen") === "granted",
  });
  if (!ask || look()[ask]) return look();
  if (ask === "microphone") {
    // The system asks by itself the first time. After a no, only its settings can change that.
    const isNew = parts.status("microphone") === "not-determined";
    if (isNew && (await parts.askMicrophone())) return look();
  } else if (ask === "accessibility") parts.isTrusted(true);
  else await parts.askScreen().catch(() => {});
  parts.openPane(PANES[ask]);
  return look();
}

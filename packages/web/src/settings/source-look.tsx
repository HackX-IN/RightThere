// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.

import { COMPOSIO, isComposio } from "@rightthere/server/app-catalog";
import {
  AppWindow,
  Blocks,
  CalendarClock,
  Code2,
  FolderGit2,
  Globe,
  type LucideIcon,
  MousePointer2,
  MousePointerClick,
  SquareTerminal,
  Video,
} from "lucide-react";
import type { ToolSource } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";

export const KIND_ICON = {
  mcp: Globe,
  openapi: Code2,
  program: SquareTerminal,
  builtin: Blocks,
  claude: Blocks,
} as const;
/** Our own parts, by the name they have on the server. */
export const BUILTIN: Record<string, { label: string; about: string; icon: LucideIcon }> = {
  browser: {
    label: "Browser",
    about:
      "Each bot has a browser of its own. Watch it beside the chat, take over and sign in there.",
    icon: AppWindow,
  },
  apps: {
    label: "Programs",
    about: "Reads and uses the programs you choose on this computer. Every click asks you first.",
    icon: MousePointerClick,
  },
  screen: {
    label: "Screen",
    about:
      "Lets a bot see one window and use it with the mouse and keyboard, when nothing else can do the task. It asks you for each window.",
    icon: MousePointer2,
  },
  code: {
    label: "Code runner",
    about: "Python and JavaScript without network, files or access to this computer.",
    icon: SquareTerminal,
  },
  schedules: {
    label: "Schedules",
    about: "Lets a bot plan its own work when you ask for it.",
    icon: CalendarClock,
  },
  projects: {
    label: "Projects",
    about: "Lets a bot learn a folder you give it in a chat. It asks you every time.",
    icon: FolderGit2,
  },
  meetings: {
    label: "Meetings",
    about: "Lets a bot plan to join a meeting when you ask for it, and read the notes later.",
    icon: Video,
  },
};
export function sourceLabel(source: Pick<ToolSource, "kind" | "name" | "target">): string {
  if (source.kind === "builtin") return BUILTIN[source.target]?.label || source.name;
  return isComposio(source) ? COMPOSIO.name : source.name;
}

export function SourceLogo({ source, className }: { source: ToolSource; className?: string }) {
  return (
    <AppLogo
      id={isComposio(source) ? COMPOSIO.id : undefined}
      fallback={
        (source.kind === "builtin" && BUILTIN[source.target]?.icon) || KIND_ICON[source.kind]
      }
      className={className ?? ""}
    />
  );
}

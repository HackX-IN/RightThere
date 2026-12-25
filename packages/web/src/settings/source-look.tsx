// Adapted from OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, Apache-2.0. Changed for RightThere; see NOTICE.
import {
  AppWindow,
  Blocks,
  CalendarClock,
  Code2,
  Globe,
  type LucideIcon,
  MousePointerClick,
  SquareTerminal,
  Video,
} from "lucide-react";
import type { ToolSource } from "../lib/api.ts";
import { AppLogo } from "../ui/app-logo.tsx";

export interface Preset {
  id: string;
  name: string;
  about: string;
  address: string;
  /** How the service lets RightThere in. `client` needs an app that the owner registers there. */
  access: "sign-in" | "key" | "client";
  help?: string;
}

export const PRESETS: Preset[] = [
  {
    id: "gmail",
    name: "Gmail",
    about: "Read, search and draft emails",
    address: "https://gmailmcp.googleapis.com/mcp/v1",
    access: "client",
    help: "Google asks every self-run app to have its own client. Create one of the type “Web application” in the Google Cloud console, under APIs & Services, Credentials.",
  },
  {
    id: "calendar",
    name: "Google Calendar",
    about: "See and plan events",
    address: "https://calendarmcp.googleapis.com/mcp/v1",
    access: "client",
    help: "Google asks every self-run app to have its own client. Create one of the type “Web application” in the Google Cloud console, under APIs & Services, Credentials.",
  },
  {
    id: "notion",
    name: "Notion",
    about: "Pages and databases",
    address: "https://mcp.notion.com/mcp",
    access: "sign-in",
  },
  {
    id: "linear",
    name: "Linear",
    about: "Issues and projects",
    address: "https://mcp.linear.app/mcp",
    access: "sign-in",
  },
  {
    id: "github",
    name: "GitHub",
    about: "Repositories, issues and pull requests",
    address: "https://api.githubcopilot.com/mcp/",
    access: "key",
    help: "A personal access token from GitHub, Settings, Developer settings. Give it only the repositories your bots need.",
  },
  {
    id: "slack",
    name: "Slack",
    about: "Channels and messages",
    address: "https://mcp.slack.com/mcp",
    access: "client",
    help: "Create an app for your workspace at api.slack.com/apps and use its client.",
  },
];

export const KIND_ICON = {
  mcp: Globe,
  openapi: Code2,
  program: SquareTerminal,
  builtin: Blocks,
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
  meetings: {
    label: "Meetings",
    about: "Lets a bot plan to join a meeting when you ask for it, and read the notes later.",
    icon: Video,
  },
};
export const sourceLabel = ({ kind, name, target }: ToolSource) =>
  (kind === "builtin" && BUILTIN[target]?.label) ||
  PRESETS.find(({ id, address }) => id === name && address === target)?.name ||
  name;

export function SourceLogo({ source, className }: { source: ToolSource; className?: string }) {
  return (
    <AppLogo
      id={PRESETS.find(({ address }) => address === source.target)?.id}
      fallback={
        (source.kind === "builtin" && BUILTIN[source.target]?.icon) || KIND_ICON[source.kind]
      }
      className={className ?? ""}
    />
  );
}

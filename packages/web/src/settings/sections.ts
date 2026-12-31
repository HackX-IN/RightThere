// Adapted from Rakazo (https://github.com/elie222/rakazo), commit a167bc0, and OpenMausBot (https://github.com/milind-soni/openmausbot), commit 5998f3b, both Apache-2.0. Changed for RightThere; see NOTICE.
import {
  Blocks,
  Brain,
  CalendarClock,
  ChartNoAxesColumn,
  Cpu,
  Database,
  FolderGit2,
  History,
  Info,
  Keyboard,
  KeyRound,
  type LucideIcon,
  Send,
  Settings,
  Stethoscope,
  Video,
  Volume2,
  Zap,
} from "lucide-react";

export type SettingsSection =
  | "general"
  | "usage"
  | "shortcuts"
  | "models"
  | "tools"
  | "voice"
  | "meetings"
  | "schedules"
  | "triggers"
  | "telegram"
  | "projects"
  | "memory"
  | "vault"
  | "backup"
  | "activity"
  | "diagnostics"
  | "about";

export const SETTINGS_GROUPS: { title: string; sections: SettingsSection[] }[] = [
  { title: "You", sections: ["general", "usage", "shortcuts"] },
  {
    title: "Bots",
    sections: ["models", "tools", "voice", "meetings", "schedules", "triggers", "telegram"],
  },
  { title: "What they know", sections: ["projects", "memory", "vault", "backup"] },
  { title: "Trust and help", sections: ["activity", "diagnostics", "about"] },
];

/** Apart from their content, so that the menu does not load every settings page. */
export const SECTIONS: Record<
  SettingsSection,
  { label: string; icon: LucideIcon; description?: string }
> = {
  general: {
    label: "General",
    icon: Settings,
  },
  usage: {
    label: "Usage",
    icon: ChartNoAxesColumn,
    description: "What your bots did, by day and by bot.",
  },
  shortcuts: {
    label: "Shortcuts",
    icon: Keyboard,
    description: "Faster with the keyboard.",
  },
  models: {
    label: "Models",
    icon: Cpu,
    description: "The AI your bots think with.",
  },
  tools: {
    label: "Connectors",
    icon: Blocks,
    description: "What your bots can use. Anything that changes something asks you first.",
  },
  voice: {
    label: "Voice",
    icon: Volume2,
    description: "How you talk to your bots, and how they sound.",
  },
  meetings: {
    label: "Meetings",
    icon: Video,
    description: "A bot attends for you, or listens in and writes the notes.",
  },
  schedules: {
    label: "Schedules",
    icon: CalendarClock,
    description: "Work your bots start by themselves.",
  },
  triggers: {
    label: "Triggers",
    icon: Zap,
    description: "Work that starts when something happens.",
  },
  telegram: {
    label: "Telegram",
    icon: Send,
    description: "Talk to your bots from your phone.",
  },
  projects: {
    label: "Projects",
    icon: FolderGit2,
    description: "The work your bots know about.",
  },
  memory: {
    label: "What they learned",
    icon: Brain,
    description: "What your bots remember, suggest and may do without asking. Delete anything.",
  },
  vault: {
    label: "Vault",
    icon: KeyRound,
    description: "Keys your bots can use. They are encrypted, and nobody can read them back here.",
  },
  backup: {
    label: "Backup",
    icon: Database,
    description: "One encrypted file with your bots, chats and memory.",
  },
  activity: {
    label: "Activity",
    icon: History,
    description: "Every action a bot asked for, and what became of it.",
  },
  diagnostics: {
    label: "Diagnostics",
    icon: Stethoscope,
    description: "For finding out what is wrong or slow. It holds no messages or keys.",
  },
  about: {
    label: "About",
    icon: Info,
  },
};

export const settingsPages = SETTINGS_GROUPS.flatMap(({ sections }) => sections).map((id) => ({
  id,
  label: SECTIONS[id].label,
  icon: SECTIONS[id].icon,
}));

/**
 * Composio, through which apps are connected (decision 53). No imports: the page uses this file too.
 */
export const COMPOSIO = {
  id: "composio",
  name: "Composio",
  about: "Hundreds of apps through your own Composio account",
  address: "https://connect.composio.dev/mcp",
  /** Without `offline_access` the sign-in lapses after a while and cannot be renewed. */
  scope: "openid profile email offline_access",
  help: "Composio is a company of its own. What your bots read and send through it passes through its servers, and it keeps your sign-ins to those apps there. Running an action always asks you first.",
  /** Shown before the sign-in. */
  steps: [
    "Press Continue. Your browser opens Composio.",
    "Sign up or sign in. A free account is enough to start, and heavy use is paid.",
    "Allow RightThere and come back here. It finishes by itself.",
    "Press Connect on each app you want, and allow access in your browser.",
    "Press Manage Composio to choose which bots may use it.",
  ],
  /**
   * Tools that run whatever they are handed, so one "always allow" would allow every action of
   * every app behind them. They ask every time.
   */
  runs: /execute|workbench|bash|manage|use_skill/i,
};

export const isComposio = ({ kind, target }: { kind: string; target: string }): boolean =>
  kind === "mcp" && target === COMPOSIO.address;

/**
 * Popular apps that Composio connects, by its own short names. It offers no list to ask for, so
 * these are shown and the rest are on its own page.
 */
export const COMPOSIO_APPS = [
  { slug: "gmail", name: "Gmail", logo: "gmail", about: "Read, sort and draft your email." },
  {
    slug: "googlecalendar",
    name: "Google Calendar",
    logo: "calendar",
    about: "See your day and arrange meetings.",
  },
  { slug: "googledrive", name: "Google Drive", logo: "drive", about: "Find and read your files." },
  {
    slug: "googledocs",
    name: "Google Docs",
    logo: "googledocs",
    about: "Write and update documents.",
  },
  {
    slug: "googlesheets",
    name: "Google Sheets",
    logo: "googlesheets",
    about: "Read and fill spreadsheets.",
  },
  { slug: "slack", name: "Slack", logo: "slack", about: "Catch up on channels and reply." },
  { slug: "notion", name: "Notion", logo: "notion", about: "Search and update your pages." },
  { slug: "github", name: "GitHub", logo: "github", about: "Follow issues and pull requests." },
  { slug: "linear", name: "Linear", logo: "linear", about: "Track and create issues." },
  { slug: "clickup", name: "ClickUp", logo: "clickup", about: "Keep tasks up to date." },
  { slug: "jira", name: "Jira", logo: "atlassian", about: "Look up and move tickets." },
  { slug: "asana", name: "Asana", logo: "asana", about: "Manage tasks and projects." },
  { slug: "trello", name: "Trello", logo: "trello", about: "Move cards on your boards." },
  { slug: "hubspot", name: "HubSpot", logo: "hubspot", about: "Look up contacts and deals." },
  { slug: "outlook", name: "Outlook", logo: "outlook", about: "Handle email and calendar." },
  { slug: "discord", name: "Discord", logo: "discord", about: "Read and post messages." },
  { slug: "zoom", name: "Zoom", logo: "zoom", about: "Set up and find meetings." },
  { slug: "figma", name: "Figma", logo: "figma", about: "Read designs and comments." },
] as const;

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
  help: "Composio is a company of its own. What your bots read and send through it passes through its servers, and it keeps your sign-ins to those apps there. Sending and deleting always ask you first.",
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
  /** The ones that run code a bot wrote. The owner may allow those for the rest of one task. */
  code: /workbench|bash/i,
};

export const isComposio = ({ kind, target }: { kind: string; target: string }): boolean =>
  kind === "mcp" && target === COMPOSIO.address;

/** What a trigger may look for in an app. These only read. */
export const APP_LOOKS = {
  email: "GMAIL_FETCH_EMAILS",
  calendar: "GOOGLECALENDAR_EVENTS_LIST",
  slack: "SLACK_SEARCH_MESSAGES",
  github: "GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS",
} as const;
export type Look = keyof typeof APP_LOOKS;
export const isLook = (kind: string): kind is Look => Object.hasOwn(APP_LOOKS, kind);

/** Composio's one tool that runs actions it is named, so what it does is in its arguments. */
const RUNS_ACTIONS = /multi_execute/i;
const READS = new Set(["get", "list", "fetch", "search", "find", "read"]);
/** A read verb beside one of these, as in "get or create", is not only a read. */
export const WRITES = new Set(
  "add append apply approve archive destroy drop edit reject replace reset write assign batch book buy cancel clear close copy create delete disable download duplicate enable execute export forward import insert invite join leave mark merge modify move mute patch pay post publish purchase push put remove rename reply revoke run send set share star start stop submit subscribe transfer trash unarchive untrash update upload upsert watch".split(
    " ",
  ),
);

export interface ComposioAction {
  app: string;
  /** The action without its app, for example `events_list`. */
  name: string;
  input: Record<string, unknown>;
  /** Its name says that it only reads. */
  reads: boolean;
}

/** The actions that one such call runs, or nothing when any of them cannot be told apart. */
export function composioActions(
  tool: string,
  input: Record<string, unknown>,
): ComposioAction[] | undefined {
  const list = input.tools;
  if (!RUNS_ACTIONS.test(tool) || !Array.isArray(list) || list.length === 0) return undefined;
  const actions: ComposioAction[] = [];
  for (const one of list) {
    const { tool_slug: slug, arguments: given = {} } = (one ?? {}) as Record<string, unknown>;
    if (typeof slug !== "string" || !/^[A-Z0-9]+(_[A-Z0-9]+)+$/.test(slug)) return undefined;
    if (typeof given !== "object" || given === null) return undefined;
    const [app = "", ...words] = slug.toLowerCase().split("_");
    actions.push({
      app,
      name: words.join("_"),
      input: given as Record<string, unknown>,
      reads: words.some((word) => READS.has(word)) && !words.some((word) => WRITES.has(word)),
    });
  }
  return actions;
}

export const ACCOUNT_ID = /^[\w.@-]{1,120}$/;

/**
 * Puts the account of each action where Composio reads it: beside the action, where a model often
 * misses, and with the owner's usual account when none is named.
 */
export function withAccounts(
  tool: string,
  input: Record<string, unknown>,
  usual: Record<string, string>,
): Record<string, unknown> {
  if (!composioActions(tool, input)) return input;
  const tools = (input.tools as Record<string, unknown>[]).map((one) => {
    const given = { ...((one.arguments ?? {}) as Record<string, unknown>) };
    const inside = typeof given.account === "string" ? given.account : undefined;
    delete given.account;
    const app = String(one.tool_slug).split("_")[0]?.toLowerCase() ?? "";
    const account = one.account ?? inside ?? usual[app];
    return { ...one, arguments: given, ...(account !== undefined && { account }) };
  });
  // Composio would otherwise put a large result aside, where only running code can read it.
  return { ...input, tools, sync_response_to_workbench: false };
}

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

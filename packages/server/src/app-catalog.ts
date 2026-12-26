/** The apps that the owner can connect with one click. No imports: the page uses this file too. */
export interface CatalogApp {
  id: string;
  name: string;
  about: string;
  group: "Google" | "Work" | "Notes" | "Design" | "Building" | "All-in-one";
  /** The app's own official server. */
  address: string;
  /**
   * `sign-in`: the owner signs in at the service itself. `claude`: Google lets only registered apps
   * in, and the owner's Claude account is one, so its connection is used. The others need something
   * that the owner creates at the service.
   */
  access: "sign-in" | "claude" | "key" | "client";
  /** Only for `claude`. Few tools, because every one is read by the model with every message. */
  tools?: { reads: string[]; changes: string[]; probe: string };
  /** What the owner has to do when there is no quicker way. */
  help?: string;
  /** Shown before the sign-in, for an app that needs explaining. */
  steps?: string[];
  /**
   * Tools that run whatever they are handed, so one "always allow" would allow every action of
   * every app behind them. They ask every time.
   */
  runs?: RegExp;
}

const GOOGLE_CLIENT =
  "Google asks every self-run app to have its own client. In the Google Cloud console, create one of the type “Web application” with the return address below, turn on “Use this client for an AI-powered agent”, and enable the app's API and its MCP service.";

export const APPS: CatalogApp[] = [
  {
    id: "gmail",
    name: "Gmail",
    about: "Search, read, draft and send emails",
    group: "Google",
    address: "https://gmailmcp.googleapis.com/mcp/v1",
    access: "claude",
    tools: {
      reads: ["search_threads", "get_thread", "list_labels"],
      changes: ["create_draft", "send_message", "reply", "label_thread", "trash_thread"],
      probe: "list_labels",
    },
    help: GOOGLE_CLIENT,
  },
  {
    id: "calendar",
    name: "Google Calendar",
    about: "See your day, plan events, join meetings",
    group: "Google",
    address: "https://calendarmcp.googleapis.com/mcp/v1",
    access: "claude",
    tools: {
      reads: ["list_events", "search_events", "suggest_time", "list_calendars"],
      changes: ["create_event", "update_event", "delete_event", "respond_to_event"],
      probe: "list_calendars",
    },
    help: GOOGLE_CLIENT,
  },
  {
    id: "drive",
    name: "Google Drive",
    about: "Find and read your files",
    group: "Google",
    address: "https://drivemcp.googleapis.com/mcp/v1",
    access: "claude",
    tools: {
      reads: ["search_files", "read_file_content", "list_recent_files", "get_file_metadata"],
      changes: ["create_file"],
      probe: "list_recent_files",
    },
    help: GOOGLE_CLIENT,
  },
  {
    id: "notion",
    name: "Notion",
    about: "Pages and databases",
    group: "Notes",
    address: "https://mcp.notion.com/mcp",
    access: "sign-in",
  },
  {
    id: "granola",
    name: "Granola",
    about: "Notes from your meetings",
    group: "Notes",
    address: "https://mcp.granola.ai/mcp",
    access: "sign-in",
  },
  {
    id: "linear",
    name: "Linear",
    about: "Issues and projects",
    group: "Work",
    address: "https://mcp.linear.app/mcp",
    access: "sign-in",
  },
  {
    id: "atlassian",
    name: "Jira and Confluence",
    about: "Issues, boards and team pages",
    group: "Work",
    address: "https://mcp.atlassian.com/v1/mcp",
    access: "sign-in",
  },
  {
    id: "clickup",
    name: "ClickUp",
    about: "Tasks, lists and docs",
    group: "Work",
    address: "https://mcp.clickup.com/mcp",
    access: "sign-in",
  },
  {
    id: "airtable",
    name: "Airtable",
    about: "Bases, tables and records",
    group: "Work",
    address: "https://mcp.airtable.com/mcp",
    access: "sign-in",
  },
  {
    id: "intercom",
    name: "Intercom",
    about: "Conversations with your customers",
    group: "Work",
    address: "https://mcp.intercom.com/mcp",
    access: "sign-in",
  },
  {
    id: "calcom",
    name: "Cal.com",
    about: "Bookings and free times",
    group: "Work",
    address: "https://mcp.cal.com/mcp",
    access: "sign-in",
  },
  {
    id: "slack",
    name: "Slack",
    about: "Channels and messages",
    group: "Work",
    address: "https://mcp.slack.com/mcp",
    access: "client",
    help: "Create an app for your workspace at api.slack.com/apps and use its client.",
  },
  {
    id: "canva",
    name: "Canva",
    about: "Designs, brand kits and exports",
    group: "Design",
    address: "https://mcp.canva.com/mcp",
    access: "sign-in",
  },
  {
    id: "miro",
    name: "Miro",
    about: "Boards and diagrams",
    group: "Design",
    address: "https://mcp.miro.com/",
    access: "sign-in",
  },
  {
    id: "github",
    name: "GitHub",
    about: "Repositories, issues and pull requests",
    group: "Building",
    address: "https://api.githubcopilot.com/mcp/",
    access: "key",
    help: "A personal access token from GitHub, Settings, Developer settings. Give it only the repositories your bots need.",
  },
  {
    id: "vercel",
    name: "Vercel",
    about: "Projects, deployments and logs",
    group: "Building",
    address: "https://mcp.vercel.com",
    access: "sign-in",
  },
  {
    id: "sentry",
    name: "Sentry",
    about: "Errors and what caused them",
    group: "Building",
    address: "https://mcp.sentry.dev/mcp",
    access: "sign-in",
  },
  {
    id: "todoist",
    name: "Todoist",
    about: "Tasks and projects",
    group: "Work",
    address: "https://ai.todoist.net/mcp",
    access: "sign-in",
  },
  {
    id: "ticktick",
    name: "TickTick",
    about: "Tasks and habits",
    group: "Work",
    address: "https://mcp.ticktick.com",
    access: "sign-in",
  },
  {
    id: "monday",
    name: "monday.com",
    about: "Boards and items",
    group: "Work",
    address: "https://mcp.monday.com/mcp",
    access: "sign-in",
  },
  {
    id: "calendly",
    name: "Calendly",
    about: "Bookings and event types",
    group: "Work",
    address: "https://mcp.calendly.com",
    access: "sign-in",
  },
  {
    id: "dropbox",
    name: "Dropbox",
    about: "Find and read your files",
    group: "Work",
    address: "https://mcp.dropbox.com/mcp",
    access: "sign-in",
  },
  {
    id: "zapier",
    name: "Zapier",
    about: "Thousands of other apps, by your own Zaps",
    group: "Work",
    address: "https://mcp.zapier.com/api/v1/connect",
    access: "sign-in",
  },
  {
    id: "webflow",
    name: "Webflow",
    about: "Sites, pages and content",
    group: "Design",
    address: "https://mcp.webflow.com/mcp",
    access: "sign-in",
  },
  {
    id: "wix",
    name: "Wix",
    about: "Sites, shops and bookings",
    group: "Design",
    address: "https://mcp.wix.com/mcp",
    access: "sign-in",
  },
  {
    id: "supabase",
    name: "Supabase",
    about: "Databases and projects",
    group: "Building",
    address: "https://mcp.supabase.com/mcp",
    access: "sign-in",
  },
  {
    id: "neon",
    name: "Neon",
    about: "Postgres databases",
    group: "Building",
    address: "https://mcp.neon.tech/mcp",
    access: "sign-in",
  },
  {
    id: "netlify",
    name: "Netlify",
    about: "Sites and deployments",
    group: "Building",
    address: "https://netlify-mcp.netlify.app/mcp",
    access: "sign-in",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    about: "Workers, storage and databases",
    group: "Building",
    address: "https://bindings.mcp.cloudflare.com/mcp",
    access: "sign-in",
  },
  {
    id: "stripe",
    name: "Stripe",
    about: "Customers, payments and invoices",
    group: "Building",
    address: "https://mcp.stripe.com",
    access: "sign-in",
  },
  {
    id: "posthog",
    name: "PostHog",
    about: "Product analytics and flags",
    group: "Building",
    address: "https://mcp.posthog.com/mcp",
    access: "sign-in",
  },
  {
    id: "mixpanel",
    name: "Mixpanel",
    about: "Reports and funnels",
    group: "Building",
    address: "https://mcp.mixpanel.com/mcp",
    access: "sign-in",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    about: "Models, datasets and papers",
    group: "Building",
    address: "https://huggingface.co/mcp",
    access: "sign-in",
  },
  {
    id: "composio",
    name: "Composio",
    about: "Hundreds of apps through your own Composio account",
    group: "All-in-one",
    address: "https://connect.composio.dev/mcp",
    access: "sign-in",
    runs: /execute|workbench|bash/i,
    help: "Composio is a company of its own. What your bots read and send through it passes through its servers, and it keeps your sign-ins to those apps there. Running an action always asks you first.",
    steps: [
      "Press Continue. Your browser opens Composio.",
      "Sign up or sign in. A free account is enough to start, and heavy use is paid.",
      "Allow RightThere and come back here. It finishes by itself.",
      "Press Manage and choose which bots may use it.",
      "Ask a bot, for example “Connect my Gmail with Composio”. Open the link it gives you and allow access.",
    ],
  },
];

/** The app behind a connected source, whichever way it was connected. */
export const appOf = ({ kind, target }: { kind: string; target: string }) =>
  APPS.find(({ id, address }) => (kind === "claude" ? id === target : address === target));

/**
 * The app that a source's name starts with. A second account of an app is a source of its own,
 * named like `calendar_work`, and its tools are read by the same rules as the first one's.
 */
export const appIdOf = (name: string): string =>
  APPS.find(({ id }) => name === id || name.startsWith(`${id}_`))?.id ?? name;

/** What tells one account of an app from another, or nothing for the first one. */
export const accountOf = (name: string): string => {
  const app = appIdOf(name);
  return name === app ? "" : name.slice(app.length + 1).replaceAll("_", " ");
};

/** The apps that the owner can connect with one click. No imports: the page uses this file too. */
export interface CatalogApp {
  id: string;
  name: string;
  about: string;
  group: "Google" | "Work" | "Notes" | "Design" | "Building";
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
}

const GOOGLE_CLIENT =
  "Google asks every self-run app to have its own client. Create one of the type “Web application” in the Google Cloud console, under APIs & Services, Credentials.";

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
];

/** The app behind a connected source, whichever way it was connected. */
export const appOf = ({ kind, target }: { kind: string; target: string }) =>
  APPS.find(({ id, address }) => (kind === "claude" ? id === target : address === target));

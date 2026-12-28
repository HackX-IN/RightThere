import { FolderOpen, Globe, type LucideIcon, Webhook } from "lucide-react";
import type { api } from "../lib/api.ts";

export type Trigger = Awaited<ReturnType<typeof api.triggers.list>>[number];
export type Kind = Trigger["kind"];

export interface Source {
  /** What happens, as the owner chooses it. */
  label: string;
  logo?: string;
  icon?: LucideIcon;
  /** The app at Composio that it looks into, and the app's own name. */
  app?: { slug: string; name: string };
  /** What is typed to say what to look for. */
  field?: { label: string; help: string; placeholder: string; needed?: string };
  /** Said in the list, with what was typed. */
  about: (query: string) => string;
}

export const SOURCES: Record<Kind, Source> = {
  email: {
    label: "A new email arrives",
    logo: "gmail",
    app: { slug: "gmail", name: "Gmail" },
    field: {
      label: "Gmail search",
      help: "Such as from:client.com. Leave empty for every new mail.",
      placeholder: "from:client.com",
    },
    about: (query) => (query ? `New email: ${query}` : "Every new email"),
  },
  calendar: {
    label: "A calendar event is about to start",
    logo: "calendar",
    app: { slug: "googlecalendar", name: "Google Calendar" },
    about: (query) => `${query === "60" ? "An hour" : `${query} minutes`} before an event`,
  },
  slack: {
    label: "A Slack message matches",
    logo: "slack",
    app: { slug: "slack", name: "Slack" },
    field: {
      label: "Slack search",
      help: "What you would type in Slack's own search box.",
      placeholder: "in:#support refund",
      needed: "Say what to look for in Slack.",
    },
    about: (query) => `Slack message: ${query}`,
  },
  github: {
    label: "A GitHub issue or pull request opens",
    logo: "github",
    app: { slug: "github", name: "GitHub" },
    field: {
      label: "GitHub search",
      help: "Add is:issue or is:pr for only one of the two.",
      placeholder: "repo:owner/name",
      needed: "Say what to look for on GitHub.",
    },
    about: (query) => `GitHub: ${query}`,
  },
  page: {
    label: "A web page or feed changes",
    icon: Globe,
    field: {
      label: "Address",
      help: "A page, or an RSS or Atom feed. Looked at every 15 minutes, without signing in.",
      placeholder: "https://example.com/news",
      needed: "Give the address of the page.",
    },
    about: (query) => `Change at ${query.replace(/^https?:\/\//, "")}`,
  },
  folder: {
    label: "A file arrives in a folder",
    icon: FolderOpen,
    field: {
      label: "Folder",
      help: "New text, Word and Excel files are read to the bot, so choose a folder it may see. Folders inside are left out.",
      placeholder: "The whole path of the folder",
      needed: "Choose a folder.",
    },
    about: (query) => `New file in ${query.split(/[\\/]/).filter(Boolean).at(-1) ?? query}`,
  },
  webhook: {
    label: "A program calls a web address",
    icon: Webhook,
    about: () => "When its address is called",
  },
};
export const KINDS = Object.keys(SOURCES) as Kind[];
export const BEFORE = [
  { value: "10", label: "10 minutes before" },
  { value: "30", label: "30 minutes before" },
  { value: "60", label: "An hour before" },
];

/** A workflow that is ready but for the details. */
export interface Recipe {
  kind: Kind;
  title: string;
  about: string;
  query?: string;
  tasks: string[];
}

export const RECIPES: Recipe[] = [
  {
    kind: "calendar",
    title: "Brief me before meetings",
    about: "Who comes, what it is about and what you should know.",
    query: "30",
    tasks: [
      "Brief me for this event in five short lines: who comes, what it is about, what I should know from our chats and your memory, and one question worth asking.",
    ],
  },
  {
    kind: "email",
    title: "Draft replies to mail",
    about: "One bot sums it up, the next writes a draft. Nothing is sent without your OK.",
    tasks: [
      "Sum up what each mail wants from me and by when. Skip newsletters and receipts.",
      "Draft a short, friendly reply to each mail that needs one. Show me the drafts. Do not send them.",
    ],
  },
  {
    kind: "github",
    title: "Sort new issues",
    about: "What it is, how urgent, and what is missing.",
    query: "repo:owner/name is:issue",
    tasks: [
      "For each issue say whether it is a bug, a question or a wish, how urgent it is, and what information is missing.",
    ],
  },
  {
    kind: "folder",
    title: "Sum up new files",
    about: "Drop a file in a folder and read the short version in the chat.",
    tasks: ["Sum up each file in five lines, with every amount, date and name that matters."],
  },
  {
    kind: "page",
    title: "Watch a page for news",
    about: "A blog, a price or a status page, looked at every 15 minutes.",
    tasks: ["Tell me in two lines what is new, with the link, and whether I should care."],
  },
  {
    kind: "slack",
    title: "Catch questions in Slack",
    about: "Suggests an answer as soon as somebody asks.",
    query: "in:#support",
    tasks: ["If this is a question, suggest a short answer that I could post. Otherwise say so."],
  },
];

export const STATES = {
  queued: { text: "Waiting", dot: "bg-blue" },
  running: { text: "Running", dot: "bg-blue animate-pulse" },
  done: { text: "Done", dot: "bg-success" },
  failed: { text: "Failed", dot: "bg-danger" },
  stopped: { text: "Stopped", dot: "bg-ink-tertiary" },
  gone: { text: "Its chat was deleted", dot: "bg-ink-tertiary" },
};

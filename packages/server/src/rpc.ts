import { ORPCError, os } from "@orpc/server";
import type { Engine } from "@rightthere/llm";
import { z } from "zod";
import type { Apps } from "./apps.ts";
import { BackupError } from "./backup.ts";
import type { BrowserTools } from "./browser.ts";
import type { BrowserViews } from "./browser-view.ts";
import { type Chat, ChatError } from "./chat.ts";
import type { Control } from "./control.ts";
import type { Db } from "./db.ts";
import type { Ears } from "./ears.ts";
import type { Events } from "./events.ts";
import { FileError } from "./files.ts";
import { LearnError } from "./learned.ts";
import type { Meetings } from "./meetings.ts";
import type { Mouth } from "./mouth.ts";
import type { Projects } from "./projects.ts";
import { QuestionError } from "./questions.ts";
import type { Schedules } from "./schedules.ts";
import type { Telegram } from "./telegram.ts";
import type { ToolSettings } from "./tool-settings.ts";
import { NotStartedError } from "./tool-source.ts";
import { type Toolbox, ToolboxError } from "./toolbox.ts";
import type { Triggers } from "./triggers.ts";
import { type Vault, VaultLockedError } from "./vault.ts";
import type { VaultLock } from "./vault-lock.ts";
import type { VoiceApprovals } from "./voice-approvals.ts";
import type { Voices } from "./voices.ts";

export interface Services {
  db: Db;
  vault: Vault;
  chat: Chat;
  events: Events;
  engines: Record<string, Engine>;
  toolbox: Toolbox;
  toolSettings: ToolSettings;
  schedules: Schedules;
  triggers: Triggers;
  projects: Projects;
  telegram: Telegram;
  ears: Ears;
  voices: Voices;
  voiceApprovals: VoiceApprovals;
  mouth: Mouth;
  meetings: Meetings;
  browser?: BrowserTools;
  browserViews?: BrowserViews;
  /** Only on Windows and macOS. */
  apps?: Apps;
  /** Only where a bot can use the mouse and the keyboard. */
  control?: Control;
  /** Only where the key comes from the system and not from a file. */
  vaultLock?: VaultLock;
  /** Makes our own tools known again after a backup replaced the database. */
  addBuiltins?: () => Promise<void>;
  dataDir: string;
  /** The last lines written for whoever runs this, already without secrets and content. */
  reports: string[];
  /** Addresses of the web app, for coming back from a sign-in elsewhere. */
  origins: string[];
}

export const id = z.uuid();

/** Their messages are written for the owner. Every other error stays inside. */
const OWNER_ERRORS = [
  LearnError,
  QuestionError,
  ChatError,
  FileError,
  BackupError,
  ToolboxError,
  NotStartedError,
  VaultLockedError,
];

export const base = os.$context<Services>().use(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (OWNER_ERRORS.some((kind) => error instanceof kind)) {
      throw new ORPCError("CONFLICT", { message: (error as Error).message });
    }
    if (error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new ORPCError("CONFLICT", { message: "That name is already used." });
    }
    throw error;
  }
});

export function requireRow<T>(row: T | undefined): T {
  if (row === undefined) throw new ORPCError("NOT_FOUND");
  return row;
}

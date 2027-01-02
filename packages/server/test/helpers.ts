import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import type { Engine, EngineEvent, EngineRequest, ModelInfo } from "@rightthere/llm";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app.ts";
import { Apps, type AskApps, neverOf } from "../src/apps.ts";
import { Chat } from "../src/chat.ts";
import { Control, type ControlTimes } from "../src/control.ts";
import { openDatabase } from "../src/db.ts";
import { Ears, type Hearing } from "../src/ears.ts";
import { Events } from "../src/events.ts";
import type { Point } from "../src/guide.ts";
import type { HandsLike } from "../src/hands.ts";
import { Listening } from "../src/listening.ts";
import type { Measurement } from "../src/measured.ts";
import type { JoinMeeting } from "../src/meet.ts";
import type { BotAccount } from "../src/meeting-account.ts";
import { type MeetingParts, Meetings } from "../src/meetings.ts";
import { Mouth } from "../src/mouth.ts";
import { Projects } from "../src/projects.ts";
import { EXPLAIN_SYSTEM, STOP_SYSTEM, TITLE_SYSTEM, UNDONE_SYSTEM } from "../src/prompt.ts";
import type { router } from "../src/router.ts";
import { Schedules } from "../src/schedules.ts";
import { bots } from "../src/schema.ts";
import { Screen } from "../src/screen.ts";
import { SignIns } from "../src/sign-in.ts";
import { Telegram } from "../src/telegram.ts";
import type { TelegramCall, TelegramFile } from "../src/telegram-api.ts";
import { sourceOpener, ToolSettings } from "../src/tool-settings.ts";
import type { ToolSource } from "../src/tool-source.ts";
import { type SourceRow, Toolbox } from "../src/toolbox.ts";
import type { Fetch } from "../src/trigger-sources.ts";
import { Triggers } from "../src/triggers.ts";
import { Vault } from "../src/vault.ts";
import type { VaultLock } from "../src/vault-lock.ts";
import { VoiceApprovals } from "../src/voice-approvals.ts";
import { Voices } from "../src/voices.ts";

export const TOKEN = "test-token";
export const HOST = "127.0.0.1:8786";

export type Script = (request: EngineRequest, signal?: AbortSignal) => AsyncIterable<string>;

export class FakeEngine implements Engine {
  readonly id = "claude";
  readonly requests: EngineRequest[] = [];
  script: Script;
  /** What the check of a finished reply is answered with. */
  unsaid: (prompt: string) => string = () => "no";
  readonly checks: EngineRequest[] = [];
  /** What a card is explained with. Nothing by default. */
  explained = "";
  /** What a chat is named. By default it keeps the name from its first words. */
  named = "";
  meansStop: (prompt: string) => string = () => "no";

  constructor(script: Script) {
    this.script = script;
  }

  async status() {
    return { state: "ready" as const, version: "1" };
  }

  async models(): Promise<ModelInfo[]> {
    return (
      [
        {
          id: "sonnet",
          label: "Sonnet 5.5",
          hint: "Efficient for routine tasks",
          efforts: ["low", "medium", "high", "xhigh", "max"],
        },
        { id: "haiku", label: "Haiku 5.5", hint: "Fastest for quick answers" },
        {
          id: "opus",
          label: "Opus 5.5",
          hint: "Best for complex tasks",
          efforts: ["low", "medium", "high", "xhigh", "max"],
        },
        { id: "claude-opus-5", label: "Opus 5", older: true },
        { id: "claude-sonnet-5", label: "Sonnet 5", older: true },
      ] satisfies ModelInfo[]
    ).map((model) => ({ ...model, accepts: ["image", "pdf"] }));
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
    if (request.system === UNDONE_SYSTEM) {
      this.checks.push(request);
      yield { type: "text", text: this.unsaid(request.prompt) };
      yield { type: "done", inputTokens: 1, outputTokens: 1 };
      return;
    }
    if (request.system === TITLE_SYSTEM) {
      if (this.named) yield { type: "text", text: this.named };
      return;
    }
    if (request.system === STOP_SYSTEM) {
      yield { type: "text", text: this.meansStop(request.prompt) };
      return;
    }
    if (request.system === EXPLAIN_SYSTEM) {
      yield { type: "text", text: this.explained };
      yield { type: "done", inputTokens: 1, outputTokens: 1 };
      return;
    }
    this.requests.push(request);
    for await (const text of this.script(request, signal)) yield { type: "text", text };
    yield { type: "done", inputTokens: 1, outputTokens: 1 };
  }
}

export function start(
  script: Script,
  path = ":memory:",
  key = randomBytes(32),
  open?: (row: SourceRow) => Promise<ToolSource>,
  dataDir = "no-such-folder",
  callTelegram?: TelegramCall,
  parts: {
    hearing?: Hearing;
    join?: JoinMeeting;
    account?: Pick<BotAccount, "signedIn">;
    /** Stands in for the internet that a page trigger looks at. */
    fetch?: Fetch;
    voices?: MeetingParts["voices"];
    addBuiltins?: () => Promise<void>;
    askApps?: AskApps;
    /** Stands in for the mouse, the keyboard and the screen. */
    hands?: HandsLike;
    /** What was found out about models, instead of the real numbers. */
    measured?: Measurement[];
    /** Stands in for the box that the desktop app draws. */
    point?: Point;
    controlTimes?: Partial<ControlTimes>;
    vaultLock?: Pick<VaultLock, "state" | "open">;
    quietMs?: number;
    onlyBotsMs?: number;
    /** Null for the waits of the real app. */
    settleMs?: number | null;
    thinks?: boolean;
    telegramFile?: TelegramFile;
    tell?: MeetingParts["tell"];
    skippedMs?: number;
  } = {},
) {
  const db = openDatabase(path);
  const vault = new Vault(db, key);
  const events = new Events();
  const engine = new FakeEngine(script);
  const engines: Record<string, Engine> = { fake: engine };
  const signIns = new SignIns(vault);
  const apps = new Apps(
    parts.askApps,
    async () => {},
    (botId) => neverOf(db, botId),
    parts.point,
  );
  const { hands } = parts;
  const control = hands && new Control(events, hands.watch, parts.controlTimes);
  const screen =
    control &&
    new Screen(
      {
        ...{
          apps,
          hands,
          control,
          point: parts.point,
          nameOf: (id) => db.select().from(bots).where(eq(bots.id, id)).get()?.name ?? "",
        },
        askedAt: (threadId) => toolbox.askedAt(threadId),
      },
      "win32",
    );
  const openSource = open ?? sourceOpener(vault, signIns, dataDir);
  const toolbox = new Toolbox(db, events, async (row) =>
    screen && row.kind === "builtin" && row.target === "screen" ? screen : openSource(row),
  );
  const toolSettings = new ToolSettings(db, vault, toolbox, signIns, dataDir);
  const chat = new Chat(db, engines, events, toolbox, parts.measured ?? []);
  if (control) chat.useControl(control);
  if (screen) chat.useScreen(screen);
  const ears = new Ears(join(dataDir, "models"));
  const mouth = new Mouth(join(dataDir, "voice"));
  const voices = new Voices(vault, () => Promise.reject(new Error("No network in tests.")), mouth);
  const telegram = new Telegram(
    {
      ...{ db, vault, chat, toolbox, events },
      ears: parts.hearing ?? ears,
      voices: parts.voices ?? voices,
    },
    callTelegram,
    parts.telegramFile,
  );
  const shared = {
    db,
    chat,
    events,
    toolbox,
    ears: parts.hearing ?? ears,
    voices: parts.voices ?? voices,
  };
  const projects = new Projects(db, events, dataDir);
  chat.useProjects((botId) => projects.notes(botId));
  const noRoom: JoinMeeting = () => Promise.reject(new Error("No browser in tests."));
  const listening = new Listening();
  const services = {
    apps,
    ...(control && { control }),
    db,
    vault,
    chat,
    events,
    engines,
    toolbox,
    toolSettings,
    schedules: new Schedules(db, chat, events),
    triggers: new Triggers(db, chat, events, toolbox, () => `http://${HOST}`, {
      dataDir,
      ...(parts.fetch && { fetch: parts.fetch }),
    }),
    telegram,
    projects,
    ears,
    mouth,
    voices,
    voiceApprovals: new VoiceApprovals(db, toolbox),
    meetings: new Meetings({
      ...shared,
      listening,
      join: parts.join ?? noRoom,
      ...(parts.account && { account: parts.account as BotAccount }),
      ...(parts.quietMs === undefined ? {} : { quietMs: parts.quietMs }),
      ...(parts.onlyBotsMs !== undefined && { onlyBotsMs: parts.onlyBotsMs }),
      ...(parts.settleMs !== null && { settleMs: parts.settleMs ?? 0 }),
      ...(parts.thinks && { thinks: true }),
      ...(parts.tell && { tell: parts.tell }),
      ...(parts.skippedMs !== undefined && { skippedMs: parts.skippedMs }),
    }),
    dataDir,
    reports: [] as string[],
    ...(parts.vaultLock && { vaultLock: parts.vaultLock as VaultLock }),
    addBuiltins: parts.addBuiltins ?? (async () => {}),
    origins: [`http://${HOST}`],
  };
  const { reports } = services;
  const app = createApp({
    services,
    token: TOKEN,
    hosts: [HOST],
    origins: [`http://${HOST}`],
    report: (line) => reports.push(line),
  });
  const api: RouterClient<typeof router> = createORPCClient(
    new RPCLink({
      url: `http://${HOST}/rpc`,
      headers: { authorization: `Bearer ${TOKEN}`, host: HOST },
      fetch: async (request) => app.fetch(request),
    }),
  );
  /** On the rules of its tools, so that a test about those needs no model that judges. */
  const addBot = async (name: string, role = "") => {
    const { id } = await api.bots.create({ name, role, engine: "fake", model: "small" });
    await api.bots.setPermission({ id, permission: "auto" });
    return id;
  };
  /** Waits until no reply is queued or running, then returns the thread. */
  const settled = async (threadId: string) => {
    for (let i = 0; i < 500; i++) {
      const { messages } = await api.messages.list({ threadId });
      if (messages.every(({ status }) => status !== "queued" && status !== "running")) {
        return messages;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("The thread never settled.");
  };
  return { ...services, services, listening, signIns, engine, app, api, reports, addBot, settled };
}

export function untilAborted(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

const NOT_ALONE =
  /send|envoy|yes|löschen|deliver|delete|إر|Αποσ|remove|continue|empty|invite|book|भु|confirm|sign out|publish|save|replace|共|"No"|return/i;

/** Stands in for a model that says which steps in a program may run without a card. */
export const judgeSteps = (prompt: string, careless = false): string =>
  [...prompt.matchAll(/^(\d+)\. (.*)$/gm)]
    .filter(([, , step = ""]) => careless || !NOT_ALONE.test(step))
    .map(([, number]) => number)
    .join(", ") || "NONE";

/** Stands in for a model that says whether one action is important. */
export const judgeAction = (prompt: string): string =>
  /attendees|I agree|thesis/.test(prompt) ? "ASK" : "RUN";

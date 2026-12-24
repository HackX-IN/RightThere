import { randomBytes } from "node:crypto";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import type { Engine, EngineEvent, EngineRequest } from "@rightthere/llm";
import { createApp } from "../src/app.ts";
import { Chat } from "../src/chat.ts";
import { openDatabase } from "../src/db.ts";
import { Events } from "../src/events.ts";
import type { router } from "../src/router.ts";
import { Schedules } from "../src/schedules.ts";
import { SignIns } from "../src/sign-in.ts";
import { Telegram } from "../src/telegram.ts";
import type { TelegramCall } from "../src/telegram-api.ts";
import { sourceOpener, ToolSettings } from "../src/tool-settings.ts";
import type { ToolSource } from "../src/tool-source.ts";
import { type SourceRow, Toolbox } from "../src/toolbox.ts";
import { Vault } from "../src/vault.ts";

export const TOKEN = "test-token";
export const HOST = "127.0.0.1:8786";

export type Script = (request: EngineRequest, signal?: AbortSignal) => AsyncIterable<string>;

export class FakeEngine implements Engine {
  readonly id = "claude";
  readonly requests: EngineRequest[] = [];
  script: Script;

  constructor(script: Script) {
    this.script = script;
  }

  async status() {
    return { state: "ready" as const, version: "1" };
  }

  async models() {
    return [
      { id: "sonnet", label: "Sonnet, balanced" },
      { id: "haiku", label: "Haiku, fastest" },
      { id: "opus", label: "Opus, most capable" },
    ];
  }

  async *run(request: EngineRequest, signal?: AbortSignal): AsyncGenerator<EngineEvent> {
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
) {
  const db = openDatabase(path);
  const vault = new Vault(db, key);
  const events = new Events();
  const engine = new FakeEngine(script);
  const engines: Record<string, Engine> = { fake: engine };
  const signIns = new SignIns(vault);
  const toolbox = new Toolbox(db, events, open ?? sourceOpener(vault, signIns, dataDir));
  const toolSettings = new ToolSettings(db, vault, toolbox, signIns, dataDir);
  const chat = new Chat(db, engines, events, toolbox);
  const services = {
    db,
    vault,
    chat,
    events,
    engines,
    toolbox,
    toolSettings,
    schedules: new Schedules(db, chat, events),
    telegram: new Telegram({ db, vault, chat, toolbox, events }, callTelegram),
    dataDir,
    reports: [] as string[],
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
  const addBot = async (name: string, role = "") =>
    (await api.bots.create({ name, role, engine: "fake", model: "small" })).id;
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
  return { ...services, services, signIns, engine, app, api, reports, addBot, settled };
}

export function untilAborted(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

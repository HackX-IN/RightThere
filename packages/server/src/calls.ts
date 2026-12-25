import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { and, eq, gt } from "drizzle-orm";
import { type WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { Chat } from "./chat.ts";
import type { Db } from "./db.ts";
import type { Hearing } from "./ears.ts";
import type { Events } from "./events.ts";
import { bots, messages, threadBots, threads } from "./schema.ts";
import { Segmenter } from "./segmenter.ts";
import { NotStartedError } from "./tool-source.ts";
import type { Toolbox } from "./toolbox.ts";
import { type Sound, speakable } from "./voices.ts";

export const CALL_PATH = "/call";
const TICKET_MS = 30_000;
const HELLO_MS = 10_000;
const MAX_CALL_MS = 2 * 3_600_000;
/** Shorter pieces sound chopped, and the first one should still come early. */
const MIN_SPOKEN = 24;

const hello = z.union([
  z.strictObject({ ticket: z.string().max(100) }),
  z.strictObject({ telegram: z.string().max(8000) }),
]);

export interface CallParts {
  db: Db;
  chat: Chat;
  events: Events;
  toolbox: Toolbox;
  ears: Hearing;
  voices: {
    speak(
      voice: typeof bots.$inferSelect.voice,
      text: string,
      signal?: AbortSignal,
    ): Promise<Sound>;
  };
  /** The chat of the person who opened the call page at Telegram, if Telegram vouches for them. */
  fromTelegram: (data: string) => string | undefined;
}

/** Voice calls. Speech becomes messages in the normal chat, so bots, tools and approvals stay the same. */
export class Calls {
  readonly #parts: CallParts;
  readonly #tickets = new Map<string, { threadId: string; until: number }>();
  readonly #sockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  #current: Call | undefined;

  constructor(parts: CallParts) {
    this.#parts = parts;
  }

  /** Lets the app open one call. The access key itself never goes into an address. */
  ticket(threadId: string): string {
    if (!this.#parts.ears.ready()) {
      throw new NotStartedError("Install the speech model under Voice first.");
    }
    this.#partner(threadId);
    const now = Date.now();
    for (const [key, { until }] of this.#tickets) if (until < now) this.#tickets.delete(key);
    const ticket = randomBytes(32).toString("base64url");
    this.#tickets.set(ticket, { threadId, until: now + TICKET_MS });
    return ticket;
  }

  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, allowed: Allowed): void {
    if (!isOwnPage(request, CALL_PATH, allowed)) {
      refuse(socket);
      return;
    }
    this.#sockets.handleUpgrade(request, socket, head, (client) => this.#greet(client));
  }

  close(): void {
    for (const client of this.#sockets.clients) client.terminate();
    this.#sockets.close();
  }

  #greet(client: WebSocket): void {
    const timer = setTimeout(() => client.close(4401), HELLO_MS);
    client.on("error", () => client.terminate());
    client.once("close", () => clearTimeout(timer));
    keepAlive(client);
    client.once("message", (data, isBinary) => {
      clearTimeout(timer);
      let threadId: string | undefined;
      try {
        threadId = isBinary ? undefined : this.#admit(String(data));
      } catch {
        // When the check itself fails, nobody gets in.
      }
      if (!threadId) return client.close(4401);
      let bot: typeof bots.$inferSelect;
      try {
        if (!this.#parts.ears.ready()) throw new NotStartedError("");
        bot = this.#partner(threadId);
      } catch {
        return client.close(4404);
      }
      // One owner has one mouth. The newer call wins, for example after a lost connection.
      this.#current?.end(4409);
      const call = new Call(this.#parts, client, threadId, bot);
      this.#current = call;
      client.once("close", () => {
        if (this.#current === call) this.#current = undefined;
      });
    });
  }

  #admit(text: string): string | undefined {
    let parsed: z.infer<typeof hello>;
    try {
      parsed = hello.parse(JSON.parse(text));
    } catch {
      return undefined;
    }
    if ("telegram" in parsed) return this.#parts.fromTelegram(parsed.telegram);
    const ticket = this.#tickets.get(parsed.ticket);
    this.#tickets.delete(parsed.ticket);
    return ticket && ticket.until >= Date.now() ? ticket.threadId : undefined;
  }

  #partner(threadId: string) {
    const found = this.#parts.db
      .select({ bot: bots, kind: threads.kind })
      .from(threads)
      .innerJoin(threadBots, eq(threadBots.threadId, threads.id))
      .innerJoin(bots, eq(bots.id, threadBots.botId))
      .where(eq(threads.id, threadId))
      .get();
    if (found?.kind !== "direct") throw new NotStartedError("Call one bot at a time.");
    return found.bot;
  }
}

export interface Allowed {
  hosts: string[];
  origins: string[];
}

/** Any website can try to open a socket to this computer. Only our own page may. */
export function isOwnPage(request: IncomingMessage, path: string, allowed: Allowed): boolean {
  const { host = "", origin = "" } = request.headers;
  return (
    request.url === path &&
    allowed.hosts.includes(host) &&
    allowed.origins.includes(origin) &&
    new URL(origin).host === host
  );
}

/** Turns a request away. The other side may be gone already, and that must not end the server. */
export function refuse(socket: Duplex): void {
  socket.on("error", () => socket.destroy());
  socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
}

/** Notices a page that is gone without a goodbye, such as a phone that lost its network. */
export function keepAlive(client: WebSocket, everyMs = 30_000): void {
  let missed = 0;
  const timer = setInterval(() => {
    if (missed++ >= 2) return client.terminate();
    client.ping();
  }, everyMs);
  client.on("pong", () => {
    missed = 0;
  });
  client.once("close", () => clearInterval(timer));
}

class Call {
  readonly #parts: CallParts;
  readonly #client: WebSocket;
  readonly #threadId: string;
  readonly #bot: typeof bots.$inferSelect;
  readonly #ended = new AbortController();
  readonly #segments: Segmenter;
  /** Replies whose text was already read out, with what is still missing. */
  readonly #replies = new Map<number, { rest: string; any: boolean }>();
  readonly #finished = new Set<number>();
  #turn = new AbortController();
  #speaking: Promise<void> = Promise.resolve();
  #said = "";
  #since: number;
  #cloudFailed = false;

  constructor(
    parts: CallParts,
    client: WebSocket,
    threadId: string,
    bot: typeof bots.$inferSelect,
  ) {
    this.#parts = parts;
    this.#client = client;
    this.#threadId = threadId;
    this.#bot = bot;
    this.#since = this.#lastId();
    // While the owner makes a sound the bot waits. Only words make it stop.
    this.#segments = new Segmenter(
      () => this.#tell({ type: "hold" }),
      (samples) => void this.#heard(samples).catch(() => this.end(1011)),
    );
    const timer = setTimeout(() => this.end(4408), MAX_CALL_MS);
    client.on("message", (data, isBinary) => {
      if (isBinary) this.#segments.push(toFloats(data as Buffer));
    });
    client.once("close", () => {
      clearTimeout(timer);
      this.#ended.abort();
      this.#turn.abort();
    });
    void this.#follow().catch(() => this.end(1011));
    const voice = bot.voice.kind === "system" ? bot.voice.name : "";
    this.#tell({ type: "ready", name: bot.name, avatar: bot.avatar, botId: bot.id, voice });
  }

  end(code: number): void {
    this.#client.close(code);
  }

  async #heard(samples: Float32Array): Promise<void> {
    let text = "";
    try {
      text = await this.#parts.ears.transcribe(samples);
    } catch (error) {
      this.#tell({
        type: "notice",
        text:
          error instanceof NotStartedError ? error.message : "I could not make out what you said.",
      });
    }
    if (this.#ended.signal.aborted) return;
    // Loudspeakers can carry the bot's own words back into the microphone.
    if (!/[\p{L}\p{N}]/u.test(text) || isEcho(text, this.#said)) return this.#tell({ type: "go" });
    this.#turn.abort();
    this.#turn = new AbortController();
    this.#said = "";
    this.#replies.clear();
    this.#tell({ type: "drop" });
    this.#tell({ type: "heard", text });
    this.#parts.chat.stop(this.#threadId);
    this.#since = this.#lastId();
    try {
      this.#parts.chat.send(this.#threadId, text, "call");
      this.#tell({ type: "thinking" });
    } catch (error) {
      this.#tell({ type: "notice", text: error instanceof Error ? error.message : "" });
    }
  }

  async #follow(): Promise<void> {
    for await (const event of this.#parts.events.listen(this.#ended.signal)) {
      if (event.type === "typing") {
        if (event.threadId === this.#threadId) this.#typed(event.messageId, event.text);
      } else if (!event.threadId || event.threadId === this.#threadId) this.#check();
    }
  }

  #typed(id: number, text: string): void {
    if (id <= this.#since || this.#finished.has(id)) return;
    const reply = this.#replies.get(id) ?? { rest: "", any: false };
    reply.rest += text;
    this.#replies.set(id, reply);
    // Code is left out as a whole, so its end has to be there first.
    if ((reply.rest.match(/```/g)?.length ?? 0) % 2) return;
    const end = [...reply.rest.matchAll(/[.!?…:](?=\s)|\n/g)].at(-1);
    if (!end || end.index < MIN_SPOKEN) return;
    this.#say(reply.rest.slice(0, end.index + 1));
    reply.any = true;
    reply.rest = reply.rest.slice(end.index + 1);
  }

  #check(): void {
    const rows = this.#parts.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.threadId, this.#threadId),
          eq(messages.author, "bot"),
          eq(messages.via, "call"),
          gt(messages.id, this.#since),
        ),
      )
      .all();
    for (const row of rows) {
      if (row.status === "queued" || row.status === "running" || this.#finished.has(row.id))
        continue;
      this.#finished.add(row.id);
      const reply = this.#replies.get(row.id);
      this.#replies.delete(row.id);
      if (row.status === "stopped") continue;
      if (row.status === "failed") this.#say("Sorry, I could not answer that.");
      else this.#say(reply ? reply.rest : row.text);
      if (this.#parts.toolbox.hasWaiting(row.id)) {
        this.#say("I need your OK for that. It is in our chat.");
        this.#tell({ type: "approval" });
      }
      const turn = this.#turn.signal;
      void this.#speaking.then(() => turn.aborted || this.#tell({ type: "listening" }));
    }
  }

  /** One sentence after the other, in the order they were written. */
  #say(text: string): void {
    const words = speakable(text);
    if (!words) return;
    const { signal } = this.#turn;
    const { voice } = this.#bot;
    const cloud = voice.kind !== "system" && !this.#cloudFailed;
    const sound = cloud ? this.#parts.voices.speak(voice, words, signal) : undefined;
    sound?.catch(() => {});
    this.#speaking = this.#speaking.then(async () => {
      if (signal.aborted) return;
      try {
        const ready = await sound;
        if (signal.aborted) return;
        this.#said = `${this.#said} ${words}`.slice(-3000);
        this.#tell({ type: "say", text: words, ...(ready && { rate: ready.rate }) });
        if (ready) this.#client.send(ready.pcm);
      } catch (error) {
        if (signal.aborted) return;
        this.#cloudFailed = true;
        const why = error instanceof NotStartedError ? error.message : "The voice failed.";
        this.#tell({ type: "notice", text: `${why} The system's voice speaks instead.` });
        this.#said += ` ${words}`;
        this.#tell({ type: "say", text: words });
      }
    });
  }

  #lastId(): number {
    const { db } = this.#parts;
    return db.$client
      .prepare("select coalesce(max(id), 0) as id from messages")
      .pluck()
      .get() as number;
  }

  #tell(message: Record<string, unknown>): void {
    if (this.#client.readyState === this.#client.OPEN) this.#client.send(JSON.stringify(message));
  }
}

export function toFloats(bytes: Buffer): Float32Array {
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2) / 32_768;
  return samples;
}

/** Whether most of the words were just spoken by the bot itself, in the same order. */
export function isEcho(heard: string, said: string): boolean {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const own = words(heard);
  if (own.length < 3) return false;
  const spoken = ` ${words(said).join(" ")} `;
  let pairs = 0;
  for (let i = 1; i < own.length; i++) if (spoken.includes(` ${own[i - 1]} ${own[i]} `)) pairs++;
  return pairs / (own.length - 1) >= 0.7;
}

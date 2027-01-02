import { and, asc, eq, gte, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import { COMPOSIO } from "./app-catalog.ts";
import { type Chat, ChatError } from "./chat.ts";
import type { Db } from "./db.ts";
import type { Hearing } from "./ears.ts";
import type { Events } from "./events.ts";
import { FileError } from "./files.ts";
import { findMentions } from "./mentions.ts";
import { readOggOpus, writeOggOpus } from "./ogg-opus.ts";
import { outside } from "./outside.ts";
import { ownerZone } from "./owner.ts";
import {
  approvals,
  artifacts,
  bots,
  messages,
  telegramBots,
  telegramChats,
  telegramSent,
  telegramUsers,
} from "./schema.ts";
import { USE_WINDOW } from "./screen.ts";
import {
  callTelegram,
  fetchTelegramFile,
  found,
  me,
  POLL_SECONDS,
  sent,
  type TelegramCall,
  TelegramError,
  type TelegramFile,
  type Update,
  update,
  webhook,
} from "./telegram-api.ts";
import { clip, formatApproval, formatReply, splitFormatted } from "./telegram-format.ts";
import { type Approval, type Toolbox, ToolboxError } from "./toolbox.ts";
import type { Vault } from "./vault.ts";
import { VOICE_TYPE, writeDown } from "./voice-message.ts";
import { pieces, speakable, type Voices, writeWav } from "./voices.ts";

/** Telegram allows 4096. */
/** Codes of a download that will never work: the file is gone, or too large. */
const GONE = new Set([404, 413]);
const MAX_TEXT = 4000;
/** A longer artifact would fill the phone. It waits in the app. */
const MAX_ARTIFACT = 6000;
const MAX_WAIT_MS = 60_000;
/** Older replies are left out, so that a long break does not end in a flood. */
const DELIVER_MS = 2 * 86_400_000;
const MAX_STRANGERS = 5;
/** Telegram takes about one message a second for a chat. The final ones need room too. */
const SHOW_MS = 1_500;
/** A preview goes away by itself after 30 seconds, and the typing mark after 5. */
const SHOWN_AGAIN_MS = 20_000;
const TYPING_MS = 4_000;
const SHOW_CALL_MS = 5_000;
/** After a quiet week Telegram counts on from a random number, which can be far lower. */
const RECOUNT = 1000;
const MAX_NOTE_SECONDS = 5 * 60;
/** A longer reply is better read. It comes as text only. */
const MAX_SPOKEN = 1500;
const OWNER = "owner, in Telegram";
const COMMANDS = [
  { command: "bots", description: "Choose who answers" },
  { command: "stop", description: "Stop the reply" },
  { command: "help", description: "What you can do here" },
];

type Connection = typeof telegramBots.$inferSelect;
type ArtifactRow = typeof artifacts.$inferSelect;
type ReplyRow = typeof messages.$inferSelect;
const tokenName = (id: string) => `telegram.${id}.token`;
/** What a voice note said, or why nobody could tell. */
type Heard = { text: string } | { problem: string };

/** Lets the owner talk to bots at Telegram. It asks Telegram for news, so no port is opened. */
export class Telegram {
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #chat: Chat;
  readonly #toolbox: Toolbox;
  readonly #events: Events;
  readonly #call: TelegramCall;
  readonly #file: TelegramFile;
  readonly #ears: Pick<Hearing, "ready" | "transcribe">;
  readonly #voices: Pick<Voices, "canSpeak" | "speak">;
  readonly #running = new Map<string, AbortController>();
  readonly #problems = new Map<string, string>();
  /** The people who blocked a connection, so that Settings can say why nothing arrives. */
  readonly #blocked = new Map<string, Set<number>>();
  readonly #strangers = new Map<number, string>();
  readonly #delivering = new Map<string, { again: boolean }>();
  readonly #retries = new Map<string, NodeJS.Timeout>();
  /** Until when Telegram asked us to send nothing, on a clock that nobody can change. */
  readonly #quiet = new Map<string, number>();
  readonly #showing = new Set<string>();
  /** The preview that is on its way to a chat. It must not arrive after the finished message. */
  readonly #previews = new Map<string, Promise<unknown>>();
  readonly #closing = new AbortController();

  constructor(
    services: {
      db: Db;
      vault: Vault;
      chat: Chat;
      toolbox: Toolbox;
      events: Events;
      ears: Pick<Hearing, "ready" | "transcribe">;
      voices: Pick<Voices, "canSpeak" | "speak">;
    },
    call: TelegramCall = callTelegram,
    file: TelegramFile = fetchTelegramFile,
  ) {
    this.#db = services.db;
    this.#vault = services.vault;
    this.#chat = services.chat;
    this.#toolbox = services.toolbox;
    this.#events = services.events;
    this.#call = call;
    this.#file = file;
    this.#ears = services.ears;
    this.#voices = services.voices;
  }

  start(): void {
    this.#sync();
    void this.#watch();
  }

  close(): void {
    this.#closing.abort();
    for (const running of this.#running.values()) running.abort();
    for (const timer of this.#retries.values()) clearTimeout(timer);
  }

  state() {
    return {
      connections: this.#connections().map(({ id, botId, username }) => ({
        id,
        botId,
        username,
        problem: this.#problems.get(id) || this.#blockedText(id, username),
      })),
      users: this.#db.select().from(telegramUsers).all(),
      /** People who wrote but are not allowed. Their names are their own choice and prove nothing. */
      strangers: [...this.#strangers].map(([userId, name]) => ({ userId, name })),
    };
  }

  async add(token: string, botId: string | null): Promise<string> {
    const { username } = me.parse(await this.#ask(token, "getMe", {}));
    const { url } = webhook.parse(await this.#ask(token, "getWebhookInfo", {}));
    if (url) throw new ToolboxError("Another program already uses this Telegram bot.");
    if (this.#connections().some((known) => known.username === username)) {
      throw new ToolboxError(`@${username} is already connected.`);
    }
    await this.#ask(token, "setMyCommands", { commands: COMMANDS });
    const { id } = this.#db
      .insert(telegramBots)
      .values({ botId, username })
      .returning({ id: telegramBots.id })
      .get();
    this.#vault.set(tokenName(id), token);
    this.#sync();
    this.#events.changed();
    return id;
  }

  remove(id: string): void {
    this.#db.delete(telegramBots).where(eq(telegramBots.id, id)).run();
    this.#sync();
    this.#events.changed();
  }

  allow(userId: number, name: string): void {
    this.#db.insert(telegramUsers).values({ userId, name }).onConflictDoNothing().run();
    this.#strangers.delete(userId);
    this.#events.changed();
  }

  forbid(userId: number): void {
    this.#db.transaction((tx) => {
      tx.delete(telegramUsers).where(eq(telegramUsers.userId, userId)).run();
      tx.delete(telegramChats).where(eq(telegramChats.chatId, userId)).run();
    });
    this.#events.changed();
  }

  isAllowed(userId: number): boolean {
    return Boolean(
      this.#db.select().from(telegramUsers).where(eq(telegramUsers.userId, userId)).get(),
    );
  }

  #connections(): Connection[] {
    return this.#db.select().from(telegramBots).orderBy(asc(telegramBots.createdAt)).all();
  }

  #current(id: string): Connection | undefined {
    return this.#db.select().from(telegramBots).where(eq(telegramBots.id, id)).get();
  }

  /** Starts and stops the loops so that they match the saved connections. */
  #sync(): void {
    if (this.#closing.signal.aborted) return;
    const saved = new Set(this.#connections().map(({ id }) => id));
    for (const [id, running] of this.#running) {
      if (saved.has(id)) continue;
      running.abort();
      this.#running.delete(id);
      this.#problems.delete(id);
      this.#blocked.delete(id);
      clearTimeout(this.#retries.get(id));
      this.#vault.delete(tokenName(id));
    }
    for (const id of saved) {
      if (this.#running.has(id)) continue;
      const running = new AbortController();
      this.#running.set(id, running);
      void this.#poll(id, running.signal);
      void this.#deliver(id);
    }
  }

  async #watch(): Promise<void> {
    for await (const event of this.#events.listen(this.#closing.signal)) {
      if (event.type !== "changed") continue;
      try {
        this.#sync();
      } catch {
        // The database could not be read or written now. The next change tries again.
        continue;
      }
      for (const id of this.#running.keys()) {
        void this.#deliver(id);
        void this.#show(id).catch(() => {});
      }
    }
  }

  async #poll(id: string, signal: AbortSignal): Promise<void> {
    let failures = 0;
    while (!signal.aborted) {
      try {
        const token = this.#token(id);
        const news = await this.#call(
          token,
          "getUpdates",
          {
            offset: this.#current(id)?.offset ?? 0,
            timeout: POLL_SECONDS,
            allowed_updates: ["message", "callback_query"],
          },
          signal,
        );
        if (signal.aborted) return;
        for (const item of z.array(z.unknown()).parse(news)) {
          // Heard before it counts as seen, so that a note is not lost when the app closes.
          const heard = await this.#hear(token, item, signal);
          if (signal.aborted) return;
          this.#receive(id, token, item, heard);
        }
        failures = 0;
        this.#setProblem(id, "");
      } catch (error) {
        if (signal.aborted) return;
        failures++;
        this.#setProblem(id, explain(error));
        const retry = error instanceof TelegramError ? error.retryAfterMs : 0;
        await pause(Math.max(retry, Math.min(1000 * 2 ** failures, MAX_WAIT_MS)), signal);
      }
    }
  }

  /** Writes down a voice note of an allowed person. Nothing is fetched for anybody else. */
  async #hear(token: string, item: unknown, signal: AbortSignal): Promise<Heard | undefined> {
    const message = update.safeParse(item).data?.message;
    const note = message?.voice;
    const from = message?.from;
    if (!note || !from || message.chat.type !== "private" || message.chat.id !== from.id) {
      return undefined;
    }
    if (!this.isAllowed(from.id)) return undefined;
    if (!this.#ears.ready()) {
      return { problem: "I cannot hear yet. Download the speech model in Settings > Voice." };
    }
    if (note.duration > MAX_NOTE_SECONDS) {
      return { problem: "A voice note can be at most 5 minutes long." };
    }
    try {
      const where = await this.#call(token, "getFile", { file_id: note.file_id }, signal);
      const file = await this.#file(token, found.parse(where).file_path, signal);
      const sound = readOggOpus(file, 16_000, MAX_NOTE_SECONDS + 5);
      const wav = {
        name: "Voice message.wav",
        type: VOICE_TYPE,
        data: new Uint8Array(writeWav(sound)),
      } as const;
      return { text: await writeDown(wav, this.#ears, signal) };
    } catch (error) {
      // Telegram could not be reached: the loop asks for the same note again.
      if (
        signal.aborted ||
        (error instanceof TelegramError && !GONE.has(error.code) && !isRefused(error))
      ) {
        throw error;
      }
      const why = error instanceof FileError ? error.message : "I could not hear that voice note.";
      return { problem: why };
    }
  }

  /** Saves what came in and that it was seen in one step, so nothing is lost or done twice. */
  #receive(id: string, token: string, item: unknown, heard?: Heard): void {
    const { update_id: number } = z.object({ update_id: z.int() }).parse(item);
    const parsed = update.safeParse(item);
    let after: (() => Promise<unknown>) | undefined;
    const seen = () =>
      this.#db
        .update(telegramBots)
        .set({ offset: number + 1 })
        .where(eq(telegramBots.id, id))
        .run();
    try {
      this.#db.transaction(() => {
        const connection = this.#current(id);
        const behind = connection ? connection.offset - number : 1;
        if (!connection || (behind > 0 && behind < RECOUNT)) return;
        seen();
        if (parsed.success) after = this.#handle(connection, token, parsed.data, heard);
      });
    } catch {
      // One message that cannot be handled must not hold up all the later ones.
      seen();
      const from = parsed.data?.message?.from;
      if (from && parsed.data?.message?.chat.id === from.id && this.isAllowed(from.id)) {
        after = () => this.#send(token, from.id, "Something went wrong. Please send that again.");
      }
    }
    after?.().catch(() => {});
  }

  /** Returns what to tell Telegram afterwards. */
  #handle(
    connection: Connection,
    token: string,
    { message, callback_query: click }: Update,
    heard?: Heard,
  ) {
    const from = message?.from ?? click?.from;
    const chat = message?.chat ?? click?.message?.chat;
    // Only a private chat with somebody on the list. Nobody else gets an answer.
    if (!from || !chat || chat.type !== "private" || chat.id !== from.id) return undefined;
    if (!this.isAllowed(from.id)) {
      this.#noteStranger(from.id, `${from.first_name} ${from.username ? `@${from.username}` : ""}`);
      return undefined;
    }
    const say = (text: string, more = {}) => {
      return () => this.#send(token, chat.id, text, more);
    };
    if (click) {
      const [, action, target = ""] = /^([adtu]):([\w-]{36})$/.exec(click.data ?? "") ?? [];
      const closeClick = (text = "") =>
        this.#call(token, "answerCallbackQuery", { callback_query_id: click.id, text });
      if (action === "u") {
        const bot = connection.botId ? undefined : this.#bot(target);
        if (bot) this.#choose(connection, chat.id, bot.id);
        return async () => {
          await closeClick();
          if (bot) await this.#send(token, chat.id, `${bot.name} answers now.`);
        };
      }
      // Only the very message that showed the action can approve it.
      const shown = this.#sentRow(connection.id, chat.id, `approval:${target}`);
      if (!action || !shown?.sentId || shown.sentId !== click.message?.message_id) {
        return () => closeClick("This button is no longer in use.");
      }
      return async () => {
        try {
          if (action === "d") this.#chat.decline(target, OWNER);
          else {
            if (action === "t") await this.#toolbox.allowForTask(target);
            await closeClick("Working on it");
            await this.#chat.approve(target, OWNER);
          }
          if (action === "d") await closeClick("Denied");
        } catch (error) {
          if (!(error instanceof ToolboxError)) throw error;
          await closeClick(error.message.slice(0, 180));
        }
      };
    }
    // Whoever writes to us has not blocked us any more.
    if (message) this.#setBlocked(connection.id, chat.id, false);
    if (heard && "problem" in heard) return say(heard.problem);
    const text = heard?.text ?? message?.text?.trim();
    if (!text) return say("I can only read text and voice notes here.");
    const everyone = this.#db.select().from(bots).orderBy(asc(bots.createdAt)).all();
    const command = heard ? undefined : /^\/(\w+)(?:@\w+)?/.exec(text)?.[1]?.toLowerCase();
    if (command === "bots" && !connection.botId) {
      const rows = everyone.map(({ id, name }) => [{ text: name, callback_data: `u:${id}` }]);
      return say("Who should answer?", { reply_markup: { inline_keyboard: rows } });
    }
    const saved = this.#chatRow(connection.id, chat.id)?.threadId;
    if (command === "stop") {
      if (saved) this.#chat.stop(saved);
      return say("Stopped.");
    }
    if (command) {
      return say(
        connection.botId
          ? "Write to me as you do in the app. /stop ends a reply."
          : "Write to your bots here. /bots chooses who answers, and @Name asks somebody else. /stop ends a reply.",
      );
    }
    const named = connection.botId ? undefined : findMentions(text, everyone)[0];
    const chosen = connection.botId ?? named?.id;
    let threadId = saved;
    if (chosen || !threadId) {
      const botId = chosen ?? everyone[0]?.id;
      if (!botId) return say("There is no bot yet. Create one in the app.");
      threadId = this.#choose(connection, chat.id, botId);
    }
    // Somebody else wrote a forwarded message, so it is not an instruction from the owner.
    const checked = message?.forward_origin ? outside("forwarded message", text) : text;
    try {
      this.#markSent(connection.id, chat.id, `thread:${threadId}`);
      this.#chat.send(threadId, checked, "telegram");
      // A voice note is answered aloud too, until the next one is typed.
      if (heard) this.#markSent(connection.id, chat.id, `voice:${threadId}`);
      else this.#forgetSent(connection.id, chat.id, `voice:${threadId}`);
    } catch (error) {
      if (!(error instanceof ChatError)) throw error;
      return say(error.message);
    }
    return () => this.#show(connection.id);
  }

  #chatRow(telegramBotId: string, chatId: number) {
    return this.#db
      .select()
      .from(telegramChats)
      .where(and(eq(telegramChats.telegramBotId, telegramBotId), eq(telegramChats.chatId, chatId)))
      .get();
  }

  #choose(connection: Connection, chatId: number, botId: string): string {
    const threadId = this.#chat.directThread(botId);
    this.#db
      .insert(telegramChats)
      .values({ telegramBotId: connection.id, chatId, threadId })
      .onConflictDoUpdate({
        target: [telegramChats.telegramBotId, telegramChats.chatId],
        set: { threadId },
      })
      .run();
    return threadId;
  }

  #noteStranger(userId: number, name: string): void {
    if (this.#strangers.has(userId)) return;
    const oldest = [...this.#strangers.keys()][0];
    if (this.#strangers.size >= MAX_STRANGERS && oldest) this.#strangers.delete(oldest);
    this.#strangers.set(userId, name.trim().slice(0, 60));
    this.#events.changed();
  }

  /** Sends what is new. One run at a time for each connection, so nothing goes out twice. */
  async #deliver(id: string): Promise<void> {
    if ((this.#quiet.get(id) ?? 0) > performance.now()) return;
    const busy = this.#delivering.get(id);
    if (busy) {
      busy.again = true;
      return;
    }
    const state = { again: true };
    this.#delivering.set(id, state);
    clearTimeout(this.#retries.get(id));
    try {
      while (state.again) {
        state.again = false;
        const connection = this.#current(id);
        if (!connection || this.#closing.signal.aborted) return;
        const token = this.#token(id);
        for (const { chatId } of this.#db
          .select()
          .from(telegramChats)
          .where(eq(telegramChats.telegramBotId, id))
          .all()) {
          if (!this.isAllowed(chatId)) continue;
          await this.#deliverTo(connection, token, chatId);
        }
      }
    } catch (error) {
      if (this.#closing.signal.aborted) return;
      const asked = error instanceof TelegramError ? error.retryAfterMs : 0;
      if (asked > 0) this.#quiet.set(id, performance.now() + asked);
      const timer = setTimeout(
        () => {
          this.#quiet.delete(id);
          void this.#deliver(id);
        },
        Math.max(asked, 15_000),
      );
      timer.unref();
      this.#retries.set(id, timer);
    } finally {
      this.#delivering.delete(id);
    }
  }

  /**
   * While a bot works, its chat shows that it types, and the reply as it is written. Telegram calls a
   * preview without text "Thinking…". Nothing depends on it, so what fails here is left out.
   */
  async #show(id: string): Promise<void> {
    if (this.#showing.has(id)) return;
    this.#showing.add(id);
    const shown = new Map<number, { text: string; at: number; typingAt: number }>();
    let previews = true;
    try {
      while (!this.#closing.signal.aborted && this.#running.has(id)) {
        const open = this.#db
          .select({ id: messages.id, threadId: messages.threadId })
          .from(messages)
          .where(
            and(
              eq(messages.author, "bot"),
              eq(messages.via, "telegram"),
              inArray(messages.status, ["queued", "running"]),
            ),
          )
          .all();
        const chats = this.#db
          .select()
          .from(telegramChats)
          .where(eq(telegramChats.telegramBotId, id))
          .all()
          .filter(({ chatId }) => this.isAllowed(chatId));
        const work = open.flatMap((reply) =>
          chats.flatMap(({ chatId, threadId }) =>
            threadId === reply.threadId ? [{ ...reply, chatId }] : [],
          ),
        );
        if (work.length === 0) return;
        if ((this.#quiet.get(id) ?? 0) <= performance.now()) {
          const token = this.#token(id);
          for (const reply of work) {
            const now = Date.now();
            const last = shown.get(reply.id) ?? { text: "", at: 0, typingAt: 0 };
            shown.set(reply.id, last);
            const { text } = this.#chat.written(reply.id);
            try {
              if (now - last.typingAt >= TYPING_MS) {
                last.typingAt = now;
                await this.#preview(id, token, reply.chatId, "sendChatAction", {
                  action: "typing",
                });
              }
              if (!previews || (text === last.text && now - last.at < SHOWN_AGAIN_MS)) continue;
              // Asked again, because it can have finished while the typing mark was on its way.
              if (this.#chat.written(reply.id).over) continue;
              Object.assign(last, { text, at: now });
              const [first] = splitFormatted(formatReply(plainText(text)), split).slice(-1);
              await this.#preview(id, token, reply.chatId, "sendMessageDraft", {
                draft_id: reply.id,
                text: first?.text ?? "",
                ...(first?.entities.length && { entities: first.entities }),
              });
            } catch (error) {
              const asked = error instanceof TelegramError ? error.retryAfterMs : 0;
              if (asked > 0) await pause(asked, this.#closing.signal);
              // Half-written marks can be refused, and the next words mend them. A Telegram that does
              // not know previews never shows one.
              else if (isRefused(error) && !text) previews = false;
            }
          }
        }
        await pause(SHOW_MS, this.#closing.signal);
      }
    } finally {
      this.#showing.delete(id);
    }
  }

  async #preview(id: string, token: string, chatId: number, method: string, body: object) {
    const late = AbortSignal.any([this.#closing.signal, AbortSignal.timeout(SHOW_CALL_MS)]);
    const sending = this.#call(token, method, { chat_id: chatId, ...body }, late);
    const key = `${id}:${chatId}`;
    this.#previews.set(
      key,
      sending.catch(() => {}),
    );
    try {
      await sending;
    } finally {
      this.#previews.delete(key);
    }
  }

  async #deliverTo(connection: Connection, token: string, chatId: number): Promise<void> {
    const since = Math.max(connection.createdAt, Date.now() - DELIVER_MS);
    const known = this.#db
      .select({ item: telegramSent.item })
      .from(telegramSent)
      .where(and(eq(telegramSent.telegramBotId, connection.id), eq(telegramSent.chatId, chatId)))
      .all();
    const done = new Set(known.map(({ item }) => item));
    const replies = this.#db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.author, "bot"),
          inArray(messages.via, ["telegram", "schedule", "trigger"]),
          notInArray(messages.status, ["queued", "running"]),
          gte(messages.createdAt, since),
        ),
      )
      .orderBy(asc(messages.id))
      .all()
      .filter((reply) => this.#belongs(connection, reply, done));

    const made = replies.length
      ? this.#db
          .select()
          .from(artifacts)
          .where(
            inArray(
              artifacts.messageId,
              replies.map((reply) => reply.id),
            ),
          )
          .all()
      : [];
    if (replies.length > 0) await this.#previews.get(`${connection.id}:${chatId}`);
    for (const reply of replies) {
      const item = `message:${reply.id}`;
      // A call is heard, not read. Only what needs an OK comes here too.
      if (done.has(item)) continue;
      // Formatted before it is cut, so that a long code block keeps its look in every part.
      const parts = splitFormatted(
        formatReply(
          replyText(
            reply,
            !connection.botId || reply.via === "schedule" || reply.via === "trigger",
            made.filter(({ messageId }) => messageId === reply.id),
          ),
        ),
        split,
      );
      for (const [index, { text, entities }] of parts.entries()) {
        const name = `${item}:${index}`;
        if (done.has(name)) continue;
        await this.#sendOnce(connection.id, token, chatId, text, { entities });
        this.#markSent(connection.id, chatId, name);
      }
      if (reply.via === "telegram" && done.has(`voice:${reply.threadId}`)) {
        const name = `message:${reply.id}:voice`;
        if (!done.has(name)) {
          await this.#speak(token, chatId, reply.botId ?? "", reply.text);
          this.#markSent(connection.id, chatId, name);
        }
      }
      this.#markSent(connection.id, chatId, item);
    }
    for (const action of this.#toolbox.forMessages(replies.map(({ id }) => id))) {
      await this.#deliverApproval(connection, token, chatId, action, done);
    }
  }

  /**
   * A message of its own to the owner, as text and in the bot's voice: through the bot's own
   * Telegram bot, else the shared one. Sent once, and dropped if Telegram cannot be reached.
   */
  async tell(botId: string, text: string): Promise<void> {
    const all = this.#connections();
    const connection = all.find((one) => one.botId === botId) ?? all.find((one) => !one.botId);
    if (!connection) return;
    const token = this.#token(connection.id);
    const chats = this.#db
      .select()
      .from(telegramChats)
      .where(eq(telegramChats.telegramBotId, connection.id))
      .all();
    for (const { chatId } of chats) {
      if (!this.isAllowed(chatId)) continue;
      for (const part of split(text)) {
        const shown = formatReply(part);
        await this.#send(token, chatId, shown.text, { entities: shown.entities });
      }
      await this.#speak(token, chatId, botId, text);
      // Kept, so that it can be seen afterwards that it went out.
      this.#markSent(connection.id, chatId, `follow-up:${Date.now()}`);
    }
  }

  /** The same text in the bot's voice. The text is already there, so a failure loses nothing. */
  async #speak(token: string, chatId: number, botId: string, text: string) {
    const words = speakable(text);
    const voice = this.#bot(botId)?.voice ?? { kind: "system", name: "" };
    if (!words || words.length > MAX_SPOKEN) return;
    if (!this.#voices.canSpeak(voice)) return;
    let note: Buffer;
    const recording = { chat_id: chatId, action: "record_voice" };
    void this.#call(token, "sendChatAction", recording).catch(() => {});
    try {
      const sounds = [];
      for (const piece of pieces(words)) {
        sounds.push(await this.#voices.speak(voice, piece, this.#closing.signal));
      }
      note = writeOggOpus(sounds);
    } catch {
      return;
    }
    try {
      await this.#call(token, "sendVoice", {
        chat_id: chatId,
        voice: new Blob([new Uint8Array(note)], { type: "audio/ogg" }),
      });
    } catch (error) {
      // Some people do not let anybody send them voice notes.
      if (!isRefused(error)) throw error;
    }
  }

  async #deliverApproval(
    connection: Connection,
    token: string,
    chatId: number,
    action: Approval,
    done: Set<string>,
  ): Promise<void> {
    const item = `approval:${action.id}`;
    if (action.status === "waiting" && !done.has(item)) {
      const until = new Date(action.expiresAt).toLocaleString("en-GB", {
        // One from a scheduled task can wait until the next day.
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: ownerZone(this.#db),
      });
      const shown = formatApproval(action);
      const deny = { text: "Deny", callback_data: `d:${action.id}` };
      const allow = { text: "Allow", callback_data: `a:${action.id}` };
      const buttons = [deny, allow];
      // Code can do anything, so the card says what a yes for the whole task means.
      const code = action.source === COMPOSIO.id && COMPOSIO.code.test(action.tool);
      const program = this.#toolbox.offersProgram(action);
      const note = code
        ? "\n\n“Code for this task” runs more code without asking until you write again. Code can also send or delete."
        : action.source === "screen" && action.tool === USE_WINDOW
          ? "\n\nThe bot sees this window and uses your mouse and keyboard in it, for up to 60 steps or 15 minutes. Sending, deleting and buying still ask you."
          : program
            ? "\n\n“Allow for this task” lets the bot go on in this program until you write again. Sending, deleting and buying still ask you."
            : "";
      if (code) buttons.push({ text: "Code for this task", callback_data: `t:${action.id}` });
      const window = action.source === "screen" && action.tool === USE_WINDOW;
      if (window) {
        allow.text = "Ask for every action";
        buttons.push({ text: "Allow for this task", callback_data: `t:${action.id}` });
      }
      if (program) {
        buttons.push({ text: "Allow for this task", callback_data: `t:${action.id}` });
      }
      const text = `${shown.text}${note}\n\nPlease answer before ${until}.`;
      // The owner must see all of what they allow. A long action is answered in the app.
      const fits = text.length <= MAX_TEXT;
      const message = await this.#sendOnce(
        connection.id,
        token,
        chatId,
        fits
          ? text
          : `${text.slice(0, 1000)}\n[Too long for Telegram. Allow it in the app before ${until}.]`,
        {
          entities: fits ? shown.entities : clip(shown.entities, 1000),
          reply_markup: { inline_keyboard: [fits ? buttons : [deny]] },
        },
      );
      this.#markSent(connection.id, chatId, item, message);
      // The card goes at once. The plain words follow, since a model takes its time.
      if (message && fits) {
        await this.#addExplanation(
          token,
          chatId,
          message,
          action,
          `${note}\n\nPlease answer before ${until}.`,
          buttons,
        );
      }
      return;
    }
    const answered = `answered:${action.id}`;
    if (action.status === "waiting" || action.status === "running") return;
    const sentId = this.#sentRow(connection.id, chatId, item)?.sentId;
    if (!sentId || done.has(answered)) return;
    const shown = formatApproval(action, await this.#chat.explain(action.id));
    try {
      await this.#call(token, "editMessageText", {
        chat_id: chatId,
        message_id: sentId,
        text: `${shown.text.slice(0, 3000)}\n\n${OUTCOME[action.status]}`,
        entities: clip(shown.entities, 3000),
        link_preview_options: { is_disabled: true },
      });
    } catch (error) {
      // The owner may have deleted the message. That is no reason to hold up the rest.
      if (!isRefused(error)) throw error;
    }
    this.#markSent(connection.id, chatId, answered);
  }

  /** A reply goes back to where the question came from, the result of a schedule to its bot. */
  #belongs(connection: Connection, reply: ReplyRow, done: Set<string>): boolean {
    if (reply.via !== "schedule" && reply.via !== "trigger")
      return done.has(`thread:${reply.threadId}`);
    if (connection.botId) return connection.botId === reply.botId;
    const own = this.#connections().some(({ botId }) => botId && botId === reply.botId);
    const first = this.#connections().find(({ botId }) => !botId);
    return !own && first?.id === connection.id;
  }

  async #addExplanation(
    token: string,
    chatId: number,
    messageId: number,
    action: Approval,
    ending: string,
    buttons: { text: string; callback_data: string }[],
  ): Promise<void> {
    const words = await this.#chat.explain(action.id);
    const where = eq(approvals.id, action.id);
    // Answered in the meantime: the buttons must not come back.
    const status = this.#db.select().from(approvals).where(where).get()?.status;
    if (!words || status !== "waiting") return;
    const shown = formatApproval(action, words);
    const text = `${shown.text}${ending}`;
    if (text.length > MAX_TEXT) return;
    try {
      await this.#call(token, "editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text,
        entities: shown.entities,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: [buttons] },
      });
    } catch (error) {
      if (!isRefused(error)) throw error;
    }
  }

  async #send(token: string, chatId: number, text: string, more = {}): Promise<number> {
    const message = await this.#call(token, "sendMessage", {
      chat_id: chatId,
      text,
      // Telegram would otherwise open links that a bot wrote.
      link_preview_options: { is_disabled: true },
      ...more,
    });
    return sent.parse(message).message_id;
  }

  /**
   * Telegram never takes a message that it refused, so trying again would block all others. The caller
   * marks it as dealt with, and the app still has it.
   */
  async #sendOnce(id: string, token: string, chatId: number, text: string, more = {}) {
    try {
      // Marks that Telegram will not take must not cost the owner the message.
      const message = await this.#send(token, chatId, text, more).catch((error: unknown) => {
        const { entities, ...plain } = more as { entities?: unknown[] };
        if (!entities?.length || !isRefused(error) || isBlocked(error)) throw error;
        return this.#send(token, chatId, text, plain);
      });
      this.#setBlocked(id, chatId, false);
      return message;
    } catch (error) {
      if (!isRefused(error)) throw error;
      if (isBlocked(error)) this.#setBlocked(id, chatId, true);
      return undefined;
    }
  }

  #setBlocked(id: string, chatId: number, blocked: boolean): void {
    const people = this.#blocked.get(id) ?? new Set();
    if (people.has(chatId) === blocked) return;
    if (blocked) people.add(chatId);
    else people.delete(chatId);
    this.#blocked.set(id, people);
    this.#events.changed();
  }

  #blockedText(id: string, username: string): string {
    const people = this.#blocked.get(id);
    if (!people?.size) return "";
    const names = this.#db
      .select()
      .from(telegramUsers)
      .where(inArray(telegramUsers.userId, [...people]))
      .all()
      .map(({ name, userId }) => name || String(userId));
    if (names.length === 0) return "";
    return `Messages do not reach ${names.join(", ")}. Open @${username} in Telegram, unblock it and press Start.`;
  }

  #sentRow(telegramBotId: string, chatId: number, item: string) {
    return this.#db
      .select()
      .from(telegramSent)
      .where(
        and(
          eq(telegramSent.telegramBotId, telegramBotId),
          eq(telegramSent.chatId, chatId),
          eq(telegramSent.item, item),
        ),
      )
      .get();
  }

  #markSent(
    telegramBotId: string,
    chatId: number,
    item: string,
    sentId?: number | undefined,
  ): void {
    this.#db
      .insert(telegramSent)
      .values({ telegramBotId, chatId, item, sentId })
      .onConflictDoNothing()
      .run();
  }

  #forgetSent(telegramBotId: string, chatId: number, item: string): void {
    this.#db
      .delete(telegramSent)
      .where(
        and(
          eq(telegramSent.telegramBotId, telegramBotId),
          eq(telegramSent.chatId, chatId),
          eq(telegramSent.item, item),
        ),
      )
      .run();
  }

  #bot(id: string) {
    return this.#db.select().from(bots).where(eq(bots.id, id)).get();
  }

  #token(id: string): string {
    const token = this.#vault.get(tokenName(id));
    if (!token) throw new TelegramError(401, "The token is missing.");
    return token;
  }

  async #ask(token: string, method: string, body: Record<string, unknown>): Promise<unknown> {
    try {
      return await this.#call(token, method, body);
    } catch (error) {
      throw new ToolboxError(explain(error));
    }
  }

  #setProblem(id: string, problem: string): void {
    if ((this.#problems.get(id) ?? "") === problem) return;
    this.#problems.set(id, problem);
    this.#events.changed();
  }
}

const OUTCOME: Record<Exclude<Approval["status"], "waiting" | "running">, string> = {
  done: "Done.",
  failed: "Allowed, but it failed.",
  unknown: "Allowed. It may or may not have worked, so check before you try again.",
  declined: "Denied.",
  expired: 'Nobody answered in time. Nothing happened. Send "ask again" for a new request.',
};

/** Telegram cannot show an artifact. When it is all there is, a readable one goes along as text. */
function describeArtifact({ kind, title, content }: ArtifactRow, alone: boolean): string {
  const readable = kind === "document" || kind === "table";
  if (!alone || !readable || content.length > MAX_ARTIFACT)
    return `"${title}" is ready in the app.`;
  return `${title}\n\n${plainText(content)}`;
}

function replyText(reply: ReplyRow, named: boolean, made: ArtifactRow[]): string {
  const said = plainText(reply.text).trim();
  if (reply.status === "failed" && !said) return "I could not reply. The app shows why.";
  const text = [
    ...(said ? [said] : []),
    ...made.map((artifact) => describeArtifact(artifact, !said)),
    ...(reply.status === "failed" ? ["This reply broke off. The app shows why."] : []),
  ].join("\n\n");
  if (!text) return "";
  return named ? `${reply.authorName}:\n${text}` : text;
}

/** Charts become their numbers. The marks of the rest are formatted as each part is sent. */
function plainText(text: string): string {
  return text
    .split(/(```[\s\S]*?```)/)
    .map((part) => (part.startsWith("```") ? chartText(part) : part))
    .join("");
}

const chartBlock = z.object({
  title: z.string().optional(),
  labels: z.array(z.coerce.string()).min(1),
  series: z.array(z.object({ name: z.string().optional(), values: z.array(z.number()) })).min(1),
});

/** The numbers of a chart, which only the app can draw. Any other block of code stays as it is. */
function chartText(block: string): string {
  const [, source] = /^```chart\s*\n([\s\S]*?)```$/.exec(block) ?? [];
  if (source === undefined) return block;
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    return "The app shows a chart here.";
  }
  const chart = chartBlock.safeParse(data);
  if (!chart.success) return "The app shows a chart here.";
  const { title, labels, series } = chart.data;
  const lines = labels.map((label, row) => {
    const values = series.map(({ name, values }) =>
      series.length > 1 && name ? `${name} ${values[row] ?? "–"}` : `${values[row] ?? "–"}`,
    );
    return `${label}: ${values.join(", ")}`;
  });
  return [...(title ? [title] : []), ...lines].join("\n");
}

/** Cuts at the end of a line where there is one. */
export function split(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_TEXT) {
    const line = rest.lastIndexOf("\n", MAX_TEXT);
    let end = line > MAX_TEXT / 2 ? line : MAX_TEXT;
    if (/[\uD800-\uDBFF]/.test(rest[end - 1] ?? "")) end--;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  return rest ? [...parts, rest] : parts;
}

/** 403 also stands for a person who deleted their account, and 400 for one who never pressed Start. */
const isBlocked = (error: TelegramError) =>
  error.code === 403 || /chat not found/i.test(error.message);
const isRefused = (error: unknown): error is TelegramError =>
  error instanceof TelegramError && (error.code === 400 || error.code === 403);

function explain(error: unknown): string {
  if (!(error instanceof TelegramError)) return "Telegram sent something unexpected.";
  if (error.code === 401 || error.code === 404) return "Telegram does not accept this token.";
  if (error.code === 409) return "Another program uses this Telegram bot at the same time.";
  if (error.code === 429) return "Telegram asks to wait for a moment.";
  return error.message || "Telegram refused.";
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end);
  });
}

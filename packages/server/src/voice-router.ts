import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { allWritten, isOwnVoice, MAX_SPOKEN, saysStop, sentenceOf } from "./aloud.ts";
import { listenFields, meetingFields } from "./meetings.ts";
import { base, id, requireRow, type Services } from "./rpc.ts";
import { bots, messages, type Voice } from "./schema.ts";
import { ANSWER_MS, readVoiceLimit, saveVoiceLimit } from "./voice-approvals.ts";
import { readVoice, secondsOf, writeDown } from "./voice-message.ts";
import { voiceLimit } from "./voice-tiers.ts";
import { ELEVENLABS_KEY, pieces, speakable, writeWav } from "./voices.ts";

const voice = z.object({
  kind: z.enum(["system", "elevenlabs", "gemini"]),
  name: z.string().max(200),
});
const key = z
  .string()
  .trim()
  .max(4000)
  .regex(/^[!-~]*$/, "This key has characters no key has.");

/** The longest that a reply may take. */
const WAIT_MS = 30 * 60_000;

const token = z.uuid();
const replyIds = z.array(z.int().positive()).max(20);

const model = z.object({ model: z.enum(["hearing", "speaking"]) });

export const voiceRoutes = {
  state: base.handler(({ context: { db, ears, mouth, vault } }) => ({
    approvals: readVoiceLimit(db),
    hearing: ears.state(),
    speaking: mouth.state(),
    elevenlabs: vault.get(ELEVENLABS_KEY) !== undefined,
    gemini: vault.get("gemini.api-key") !== undefined,
  })),
  /** Returns at once. The state shows how far the download is. */
  download: base.input(model).handler(({ context: { ears, mouth }, input }) => {
    void (input.model === "hearing" ? ears : mouth).download();
  }),
  stopDownload: base.input(model).handler(({ context: { ears, mouth }, input }) => {
    (input.model === "hearing" ? ears : mouth).stopDownload();
  }),
  setKey: base
    .input(z.object({ key }))
    .handler(async ({ context: { vault, events, voices }, input }) => {
      if (input.key) {
        await voices.list("elevenlabs", input.key);
        vault.set(ELEVENLABS_KEY, input.key);
      } else vault.delete(ELEVENLABS_KEY);
      events.changed();
    }),
  list: base
    .input(z.object({ kind: z.enum(["elevenlabs", "gemini"]) }))
    .handler(({ context: { voices }, input }) => voices.list(input.kind)),
  /** One spoken sentence, so that the owner can hear a voice before choosing it. */
  sample: base.input(voice).handler(async ({ context: { voices }, input, signal }) => {
    const sound = await voices.speak(input, "Hi! I'm right there. How do I sound?", signal);
    return new File([new Uint8Array(writeWav(sound))], "voice.wav", { type: "audio/wav" });
  }),
  /** The owner began to speak, so everything that the answer needs is loaded meanwhile. */
  prepare: base
    .input(z.object({ threadId: id }))
    .handler(async ({ context: { ears, mouth, chat }, input }) => {
      ears.warm();
      mouth.warm();
      await chat.prepareReply(input.threadId);
    }),
  /**
   * What the owner said while they held the key. Only the words come back: the sound is not stored, and
   * nothing is sent or approved by this.
   */
  hear: base
    // `over` is what the bot was saying meanwhile.
    .input(z.object({ audio: z.instanceof(File), over: z.string().max(1000).optional() }))
    .handler(async ({ context: { ears }, input: { audio, over = "" }, signal }) => {
      const text = await writeDown(await readVoice(audio), ears, signal);
      if (saysStop(text)) return { text, stop: true };
      return { text: over && isOwnVoice(text, over) ? "" : text, stop: false };
    }),
  /** Asked while the owner sees their words, so it never holds them up. `hear` knows the common ones at once. */
  meansStop: base
    .input(z.object({ threadId: id, text: z.string().max(32_000) }))
    .handler(({ context: { chat }, input, signal }) =>
      chat.meansStop(input.threadId, input.text, signal),
    ),
  /** Sends what was heard, after the owner saw it. Returns the replies to read aloud. */
  ask: base
    .input(z.object({ threadId: id, text: z.string().trim().min(1).max(32_000) }))
    .handler(({ context: { chat }, input }) => ({
      replies: chat.send(input.threadId, input.text, "voice"),
    })),
  /** The owner said stop: the replies of this chat, and whoever uses the mouse and the keyboard. */
  stop: base.input(z.object({ threadId: id })).handler(({ context: { chat, control }, input }) => {
    chat.stop(input.threadId);
    const using = control?.state()?.threadId;
    if (using && using !== input.threadId) chat.stop(using);
  }),
  /**
   * One sentence of a reply, as soon as it is written. Without `sound` the page speaks it with a voice
   * of the system, and null means that there is no more to hear.
   */
  spoken: base
    .input(
      z.object({
        messageId: z.int().positive(),
        // One more, because a long first sentence is said in two parts.
        sentence: z
          .int()
          .min(0)
          .max(MAX_SPOKEN + 1),
        /** The page has begun with a voice of the system, and one reply has one voice. */
        plain: z.boolean().optional(),
      }),
    )
    .handler(async ({ context: { db, chat, events, voices }, input, signal }) => {
      const where = eq(messages.id, input.messageId);
      const message = requireRow(db.select().from(messages).where(where).get());
      const over = AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]);
      const parts = { events, written: chat.written };
      const isFirst = input.sentence === 0;
      const voice = voiceOf(db, message.botId);
      if (isFirst && !input.plain) voices.open(voice);
      const text = await sentenceOf(parts, message.id, input.sentence, over);
      if (!text) return null;
      if (input.plain) return { text };
      return {
        text,
        ...(await soundOf(voices, voice, text, signal, isFirst)),
      };
    }),
  /** The replies of the bots that these replies handed over to, once these are written. */
  handedOver: base
    .input(z.object({ replies: replyIds.min(1) }))
    .handler(async ({ context: { chat, events }, input, signal }) => {
      const over = AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]);
      await allWritten({ events, written: chat.written }, input.replies, over);
      return { replies: chat.handedOver(input.replies) };
    }),
  /** Up to which risk the owner approves by voice (decision 79). */
  setApprovals: base
    .input(z.object({ upTo: voiceLimit }))
    .handler(({ context: { db, events }, input }) => {
      saveVoiceLimit(db, input.upTo);
      events.changed();
    }),
  /**
   * The next action of these replies that the owner may approve by voice, to read aloud. `click` says
   * that something waits which needs the card.
   */
  offer: base
    .input(z.object({ replies: replyIds }))
    .handler(({ context: { voiceApprovals }, input }) => {
      const offer = voiceApprovals.next(input.replies);
      if (!offer || offer === "click") return offer ? { click: true as const } : null;
      const { token, tier, say, answers, tries } = offer;
      return { click: false as const, token, tier, say: pieces(say), answers, again: tries > 0 };
    }),
  /** One piece of the read-back, in the bot's voice. Without `sound` the page says it. */
  readBack: base
    .input(z.object({ messageId: z.int().positive(), token, piece: z.int().min(0).max(20) }))
    .handler(async ({ context, input, signal }) => {
      const text = pieces(context.voiceApprovals.offered(input.token)?.say ?? "")[input.piece];
      if (!text) throw new ORPCError("CONFLICT", { message: "This is no longer waiting." });
      const where = eq(messages.id, input.messageId);
      const { botId } = requireRow(context.db.select().from(messages).where(where).get());
      return { text, ...(await soundOf(context.voices, voiceOf(context.db, botId), text, signal)) };
    }),
  /** The page read all of it aloud. The time to answer starts now. */
  readToEnd: base
    .input(z.object({ token }))
    .handler(({ context: { voiceApprovals }, input }) => voiceApprovals.read(input.token)),
  /**
   * What the owner said to one offer while they held the keys. The words are judged here and not in
   * the page, and there is no way in for words without a recording.
   */
  answer: base
    .input(z.object({ token, audio: z.instanceof(File) }))
    .handler(async ({ context: { ears, chat, voiceApprovals }, input, signal }) => {
      const recording = await readVoice(input.audio);
      const startedAt = Date.now() - secondsOf(recording) * 1000;
      const text = await writeDown(recording, ears, signal).catch(() => "");
      const outcome = voiceApprovals.hear(input.token, text, startedAt);
      if (outcome !== "no") return { outcome, text, replies: [] };
      const refused = voiceApprovals.refuse(input.token);
      const next = refused && chat.decline(refused.id, refused.by);
      return { outcome, text, replies: next ? [next] : [] };
    }),
  /** Does what was just approved by voice, once. Returns the reply that tells how it went. */
  carryOut: base
    .input(z.object({ token }))
    .handler(async ({ context: { chat, voiceApprovals }, input }) => {
      const approved = voiceApprovals.take(input.token);
      if (!approved) throw new ORPCError("CONFLICT", { message: NOT_DONE });
      const next = await chat.approve(approved.id, approved.by);
      return { replies: next ? [next] : [] };
    }),
  /** Reads one piece of a message aloud, in the voice of the bot that wrote it. */
  read: base
    .input(z.object({ messageId: z.number().int().positive(), piece: z.int().min(0).max(500) }))
    .handler(async ({ context: { db, voices }, input, signal }) => {
      const where = eq(messages.id, input.messageId);
      const message = requireRow(db.select().from(messages).where(where).get());
      const bot = message.botId
        ? db.select().from(bots).where(eq(bots.id, message.botId)).get()
        : undefined;
      const all = pieces(speakable(message.text));
      const words = all[input.piece];
      if (!words) throw new ORPCError("CONFLICT", { message: "There is nothing to read." });
      const sound = await voices.speak(bot?.voice ?? { kind: "system", name: "" }, words, signal);
      const file = new File([new Uint8Array(writeWav(sound))], "message.wav", {
        type: "audio/wav",
      });
      return { sound: file, pieces: all.length };
    }),
  choose: base
    .input(
      z.object({
        id,
        voice,
      }),
    )
    .handler(({ context: { db, events }, input }) => {
      requireRow(db.select().from(bots).where(eq(bots.id, input.id)).get());
      db.update(bots).set({ voice: input.voice }).where(eq(bots.id, input.id)).run();
      events.changed();
    }),
};

const NOT_DONE = `Nothing was done. An approval by voice counts for ${ANSWER_MS / 1000} seconds and only for what was read aloud.`;

function voiceOf(db: Services["db"], botId: string | null): Voice {
  const bot = botId ? db.select().from(bots).where(eq(bots.id, botId)).get() : undefined;
  return bot?.voice ?? { kind: "system", name: "" };
}

/** Nothing when a voice of the system has to say it. */
async function soundOf(
  voices: Services["voices"],
  voice: Voice,
  text: string,
  signal: AbortSignal | undefined,
  hurry = false,
): Promise<{ sound?: File }> {
  const sound = await voices.soon(voice, text, signal, hurry);
  if (!sound) return {};
  const file = new File([new Uint8Array(writeWav(sound))], "reply.wav", { type: "audio/wav" });
  return { sound: file };
}

export const meetingRoutes = {
  list: base.handler(({ context: { meetings } }) => meetings.list()),
  /** The one account that the bots join meetings with. */
  account: base.handler(
    ({ context: { meetings } }) =>
      meetings.account?.state() ?? {
        signingIn: false,
        name: "",
        added: false,
      },
  ),
  signIn: base.handler(({ context: { meetings } }) => meetings.account?.signIn()),
  removeAccount: base.handler(({ context: { meetings } }) => meetings.account?.remove()),
  add: base
    .input(meetingFields)
    .handler(({ context: { meetings }, input }) => ({ id: meetings.add(input) })),
  listen: base
    .input(listenFields)
    .handler(({ context: { meetings }, input }) => meetings.listen(input)),
  leave: base
    .input(z.object({ id }))
    .handler(({ context: { meetings }, input }) => meetings.leave(input.id)),
  remove: base
    .input(z.object({ id }))
    .handler(({ context: { meetings }, input }) => meetings.remove(input.id)),
};

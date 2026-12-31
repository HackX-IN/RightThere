import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { isOwnVoice, MAX_SPOKEN, saysStop, sentenceOf } from "./aloud.ts";
import { listenFields, meetingFields } from "./meetings.ts";
import { base, id, requireRow } from "./rpc.ts";
import { bots, messages } from "./schema.ts";
import { readVoice, writeDown } from "./voice-message.ts";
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

const model = z.object({ model: z.enum(["hearing", "speaking"]) });

export const voiceRoutes = {
  state: base.handler(({ context: { ears, mouth, vault } }) => ({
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
  setKey: base.input(z.object({ key })).handler(({ context: { vault, events }, input }) => {
    if (input.key) vault.set(ELEVENLABS_KEY, input.key);
    else vault.delete(ELEVENLABS_KEY);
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
        sentence: z.int().min(0).max(MAX_SPOKEN),
        /** The page has begun with a voice of the system, and one reply has one voice. */
        plain: z.boolean().optional(),
      }),
    )
    .handler(async ({ context: { db, chat, events, voices }, input, signal }) => {
      const where = eq(messages.id, input.messageId);
      const message = requireRow(db.select().from(messages).where(where).get());
      const over = AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]);
      const parts = { events, written: chat.written };
      const text = await sentenceOf(parts, message.id, input.sentence, over);
      if (!text) return null;
      const bot = message.botId
        ? db.select().from(bots).where(eq(bots.id, message.botId)).get()
        : undefined;
      const voice = bot?.voice ?? { kind: "system" as const, name: "" };
      const sound = input.plain ? undefined : await voices.soon(voice, text, signal);
      const file =
        sound && new File([new Uint8Array(writeWav(sound))], "reply.wav", { type: "audio/wav" });
      return { text, ...(file && { sound: file }) };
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

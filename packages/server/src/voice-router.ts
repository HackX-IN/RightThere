import { ORPCError } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { listenFields, meetingFields } from "./meetings.ts";
import { base, id, requireRow } from "./rpc.ts";
import { bots, messages } from "./schema.ts";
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
  /** The accounts that the bot joins meetings with. */
  accounts: base.handler(({ context: { meetings } }) => {
    const none = { signedIn: false, signingIn: false };
    return {
      meet: meetings.accounts?.meet.state() ?? none,
      clickup: meetings.accounts?.clickup.state() ?? none,
    };
  }),
  signIn: base
    .input(z.object({ site: z.enum(["meet", "clickup"]) }))
    .handler(({ context: { meetings }, input }) => meetings.accounts?.[input.site].signIn()),
  signOut: base
    .input(z.object({ site: z.enum(["meet", "clickup"]) }))
    .handler(({ context: { meetings }, input }) => meetings.accounts?.[input.site].signOut()),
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

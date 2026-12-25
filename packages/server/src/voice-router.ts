import { eq } from "drizzle-orm";
import { z } from "zod";
import { upcomingMeetings } from "./calendar.ts";
import { listenFields, meetingFields } from "./meetings.ts";
import { base, id, requireRow } from "./rpc.ts";
import { bots } from "./schema.ts";
import { ELEVENLABS_KEY, writeWav } from "./voices.ts";

const voice = z.object({
  kind: z.enum(["system", "elevenlabs", "gemini"]),
  name: z.string().max(200),
});
const key = z
  .string()
  .trim()
  .max(4000)
  .regex(/^[!-~]*$/, "This key has characters no key has.");

export const voiceRoutes = {
  state: base.handler(({ context: { ears, vault } }) => ({
    hearing: ears.state(),
    elevenlabs: vault.get(ELEVENLABS_KEY) !== undefined,
    gemini: vault.get("gemini.api-key") !== undefined,
  })),
  /** Returns at once. The state shows how far the download is. */
  download: base.handler(({ context: { ears } }) => {
    void ears.download();
  }),
  stopDownload: base.handler(({ context: { ears } }) => ears.stopDownload()),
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

export const callRoutes = {
  start: base
    .input(z.object({ threadId: id }))
    .handler(({ context: { calls }, input }) => ({ ticket: calls.ticket(input.threadId) })),
};

export const meetingRoutes = {
  list: base.handler(({ context: { meetings } }) => meetings.list()),
  /** From the owner's calendar, when it is connected. */
  upcoming: base.handler(({ context: { toolbox }, signal }) => upcomingMeetings(toolbox, signal)),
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

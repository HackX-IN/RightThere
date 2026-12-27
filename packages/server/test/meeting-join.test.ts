import { describe, expect, it } from "vitest";
import { meetingTools } from "../src/meetings.ts";
import { addBuiltins } from "../src/tool-settings.ts";
import { start } from "./helpers.ts";

const LINK = "https://meet.google.com/abc-defg-hij";

const signedIn = { state: () => ({ signedIn: true, signingIn: false }) };
const parts = {
  accounts: { meet: signedIn, clickup: signedIn },
  hearing: { ready: () => true, transcribe: async () => "" },
  join: async () => ({
    noticeSent: true,
    isOpen: async () => true,
    speak: async () => {},
    leave: async () => {},
  }),
};

describe("joining a meeting that the owner asked for", () => {
  async function send(text: string, url: string) {
    const world: ReturnType<typeof start> = start(
      async function* ({ tools }) {
        await tools?.call("meetings_join", { title: "Sync", url });
        yield "On it.";
      },
      undefined,
      undefined,
      async () => meetingTools(() => world.meetings),
      undefined,
      undefined,
      parts,
    );
    const botId = await world.addBot("Mira");
    await addBuiltins(world.db, world.toolbox, ["meetings"]);
    const thread = await world.api.threads.create({ title: "Mira", botIds: [botId] });
    await world.api.messages.send({ threadId: thread.id, text });
    const messages = await world.settled(thread.id);
    const action = messages.flatMap(({ actions, steps }) => [...actions, ...steps])[0];
    world.chat.stop();
    await world.meetings.close();
    return action?.status;
  }
  it("needs no approval for the link the owner gave", async () => {
    expect(await send(`Join ${LINK}.`, LINK)).toBe("done");
  });

  it("is asked again when it only says that it is going", async () => {
    let replies = 0;
    const world: ReturnType<typeof start> = start(
      async function* ({ tools }) {
        if (++replies === 1) yield "I'm on my way into the meeting now.";
        else {
          await tools?.call("meetings_join", { title: "Sync", url: LINK });
          yield "On it.";
        }
      },
      undefined,
      undefined,
      async () => meetingTools(() => world.meetings),
      undefined,
      undefined,
      parts,
    );
    const botId = await world.addBot("Mira");
    await addBuiltins(world.db, world.toolbox, ["meetings"]);
    const thread = await world.api.threads.create({ title: "Mira", botIds: [botId] });
    await world.api.messages.send({ threadId: thread.id, text: `Join ${LINK} now.` });
    await expect.poll(async () => (await world.api.meetings.list()).length).toBe(1);
    world.chat.stop();
    await world.meetings.close();
  });

  it("asks for a link that the owner did not give", async () => {
    expect(await send(`Join ${LINK}.`, "https://meet.google.com/zzz-zzzz-zzz")).toBe("waiting");
    expect(await send("Join my next meeting.", LINK)).toBe("waiting");
  });
});

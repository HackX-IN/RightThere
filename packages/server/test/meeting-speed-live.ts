// Times a meeting with the real model and the real voice, without a real call. Uses the owner's plan.
// node packages/server/test/meeting-speed-live.ts <folder of the voice model>
import { ClaudeCliEngine } from "@rightthere/llm";
import { Mouth } from "../src/mouth.ts";
import { start } from "./helpers.ts";

const real = new ClaudeCliEngine();
const mouth = new Mouth(process.argv[2] ?? "");
let say: (speaker: string, text: string) => void = () => {};
let first: ((at: number) => void) | undefined;
let sounds = 0;
const world = start(
  async function* (request) {
    for await (const event of real.run({ ...request, model: "sonnet" })) {
      if (event.type === "text") yield event.text;
    }
  },
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  {
    join: async ({ onSaid }) => {
      say = onSaid ?? say;
      return {
        noticeSent: true,
        isOpen: async () => true,
        speak: async ({ pcm, rate }) => {
          sounds++;
          first?.(Date.now());
          first = undefined;
          await new Promise((resolve) => setTimeout(resolve, (pcm.length / 2 / rate) * 1000));
        },
        leave: async () => {},
      };
    },
    settleMs: null,
    thinks: true,
    hearing: { ready: () => true, transcribe: async () => "" },
    voices: {
      canSpeak: () => true,
      speak: (voice, text, signal, pace) => mouth.speak(voice.name, text, signal, pace),
    },
  },
);
Object.assign(world.engine, {
  prepare: (request: object) => real.prepare({ ...request, model: "sonnet" } as never),
});
const botId = await world.addBot("Jet");
await world.api.meetings.add({
  ...{ botId, title: "Speed", url: "https://meet.google.com/abc-defg-hij" },
  ...{ startsAt: Date.now(), speaks: true },
  brief:
    "Speak for me about the release. Open: the Windows test. Done: faster answers, notes fixed.",
});
await new Promise((resolve) => setTimeout(resolve, 9_000));
const lines = async () => (await world.api.meetings.list())[0]?.transcript ?? [];
for (const text of [
  "What is still open before we can release?",
  "Should we ship on Friday or wait until Monday?",
  "We lost a client today.",
  "Ravi does the release notes, not the website.",
]) {
  const began = Date.now();
  const before = (await lines()).length;
  const heard = new Promise<number>((resolve) => {
    first = resolve;
  });
  sounds = 0;
  say("Ana", `Jet, ${text}`);
  const at = await Promise.race([
    heard,
    new Promise<number>((resolve) => setTimeout(() => resolve(0), 20_000)),
  ]);
  while ((await lines()).length < before + 2 && Date.now() - began < 40_000) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  console.log(`first sound ${at - began} ms, ${sounds} sounds:`, (await lines()).at(-1)?.text);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
}
process.exit(0);

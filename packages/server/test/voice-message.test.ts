import { expect, it, vi } from "vitest";
import { readVoice, writeDown } from "../src/voice-message.ts";
import { type Script, start } from "./helpers.ts";

const RATE = 16_000;

function recording(seconds: number, sample = (_: number) => 0.3): File {
  const length = seconds * RATE;
  const data = Buffer.alloc(44 + length * 2);
  data.write("RIFF", 0);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  for (let index = 0; index < length; index++) {
    data.writeInt16LE(Math.round(sample(index) * 32_767), 44 + index * 2);
  }
  return new File([data], "x.wav", { type: "audio/wav" });
}

it("takes only what our own recorder writes, up to five minutes", async () => {
  await expect(readVoice(recording(1))).resolves.toMatchObject({ type: "audio/wav" });
  await expect(readVoice(new File(["RIFF of something else"], "x.wav"))).rejects.toThrow(
    "recorded",
  );
  const stereo = Buffer.from(await recording(1).arrayBuffer());
  stereo.writeUInt16LE(2, 22);
  await expect(readVoice(new File([stereo], "x.wav"))).rejects.toThrow("recorded");
  const long = new File([new Uint8Array(44 + 302 * RATE * 2)], "x.wav");
  await expect(readVoice(long)).rejects.toThrow("5 minutes");
});

it("cuts a long recording where nobody speaks, and loses nothing", async () => {
  const quiet = 24 * RATE;
  const voice = await readVoice(
    recording(40, (index) => (index >= quiet && index < quiet + RATE / 2 ? 0 : 0.3)),
  );
  const lengths: number[] = [];
  const text = await writeDown(voice, {
    transcribe: async (samples) => `part ${lengths.push(samples.length)}`,
  });
  expect(text).toBe("part 1 part 2");
  expect(lengths[0]).toBeGreaterThanOrEqual(quiet);
  expect(lengths[0]).toBeLessThan(quiet + RATE / 2);
  expect(lengths.reduce((sum, one) => sum + one, 0)).toBe(40 * RATE);
});

it("gives the bot the words and keeps the sound for the owner", async () => {
  const prompts: string[] = [];
  const files: unknown[] = [];
  const script: Script = async function* (request) {
    prompts.push(request.prompt);
    files.push(...(request.files ?? []));
    yield "Hello.";
  };
  const server = start(script);
  const botId = await server.addBot("Kit");
  const { id: threadId } = await server.api.threads.create({ title: "Kit", botIds: [botId] });
  const hear = vi.spyOn(server.services.ears, "transcribe").mockResolvedValue("Buy some milk");
  await server.api.messages.sendVoice({ threadId, audio: recording(1) });
  await server.settled(threadId);

  const [sent] = (await server.api.messages.list({ threadId })).messages;
  expect(sent?.text).toBe("Buy some milk");
  expect(sent?.files).toMatchObject([{ type: "audio/wav" }]);
  expect(prompts[0]).toContain("A voice message, written down by the computer");
  expect(prompts[0]).toContain("Buy some milk");
  expect(files).toEqual([]);
  const sound = await server.api.messages.file({ id: sent?.files[0]?.id ?? "" });
  expect(sound.size).toBe(44 + RATE * 2);

  hear.mockResolvedValue("");
  await expect(server.api.messages.sendVoice({ threadId, audio: recording(1) })).rejects.toThrow(
    "No words",
  );
  expect((await server.api.messages.list({ threadId })).messages).toHaveLength(2);
});

it("does not take a voice message as an ordinary file", async () => {
  const server = start(async function* () {
    yield "Hello.";
  });
  const botId = await server.addBot("Kit");
  const { id: threadId } = await server.api.threads.create({ title: "Kit", botIds: [botId] });
  await expect(
    server.api.messages.send({ threadId, text: "", files: [recording(1)] }),
  ).rejects.toThrow("cannot be read");
});

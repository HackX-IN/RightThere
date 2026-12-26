import { expect, it } from "vitest";
import { start } from "./helpers.ts";

it("saves the owner's edit, shows it to the bot, and refuses older or other kinds", async () => {
  let turn = 0;
  const { api, engine, addBot, settled } = start(async function* () {
    turn++;
    if (turn === 1) yield 'A<artifact kind="table" title="T">a,b</artifact>';
    else if (turn === 2) {
      yield 'B<artifact kind="table" title="T">c,d</artifact>';
      yield '<artifact kind="chart" title="C">{}</artifact>';
    } else yield "C";
  });
  const bot = await addBot("Remy");
  const { id: threadId } = await api.threads.create({ title: "x", botIds: [bot] });
  for (const text of ["one", "two"]) {
    await api.messages.send({ threadId, text });
    await settled(threadId);
  }
  const made = await api.artifacts.list({ threadId });
  const version = (content: string) => made.find((found) => found.content === content)?.id ?? "";

  await expect(api.artifacts.edit({ id: version("a,b"), content: "x" })).rejects.toThrow("newer");
  await expect(api.artifacts.edit({ id: version("{}"), content: "x" })).rejects.toThrow("Only");
  await expect(api.artifacts.edit({ id: version("c,d"), content: "  " })).rejects.toThrow();
  await expect(
    api.artifacts.edit({ id: version("c,d"), content: "x".repeat(200_001) }),
  ).rejects.toThrow("too long");
  await api.artifacts.edit({ id: version("c,d"), content: "owner,row" });

  await api.messages.send({ threadId, text: "three" });
  await settled(threadId);
  expect(engine.requests.at(-1)?.prompt).toContain("owner,row");
  expect(engine.requests.at(-1)?.prompt).toContain("The owner has edited it since");
  expect(engine.requests.at(-1)?.prompt).not.toContain("c,d");
});

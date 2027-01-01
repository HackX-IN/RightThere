import { expect, it, vi } from "vitest";
import { projects } from "../src/schema.ts";
import { start } from "./helpers.ts";

// What macOS does to a folder that the app may not read: nothing comes back for a long time.
const tries = vi.fn(() => new Promise<string>(() => {}));
vi.mock("../src/project-map.ts", () => ({
  headOf: () => tries(),
  mapProject: () => new Promise(() => {}),
}));

it("gives a bot the map it has when the folder does not answer, and does not ask again at once", async () => {
  const world = start(async function* () {});
  const botId = await world.addBot("Mira");
  world.db
    .insert(projects)
    .values({ name: "Shop", path: "/blocked", botIds: [botId], map: "Sells tea.", builtAt: 1 })
    .run();
  const began = Date.now();
  expect(await world.projects.notes(botId)).toContain("Sells tea.");
  expect(Date.now() - began).toBeLessThan(1_500);
  const again = Date.now();
  await world.projects.notes(botId);
  expect(Date.now() - again).toBeLessThan(200);
  expect(tries).toHaveBeenCalledTimes(1);
});

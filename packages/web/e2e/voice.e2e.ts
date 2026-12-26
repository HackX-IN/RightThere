import { expect, it } from "vitest";
import { openApp, openSettings } from "./world.ts";

/** Stands in for the speech model, which is a large download. */
const hearing = { ready: () => true, transcribe: async () => "Which train should I take?" };
const ready = { ready: true, loading: false, problem: "", done: 1, total: 1 };

const withEars = async () => {
  const app = await openApp({ parts: { hearing } });
  Object.assign(app.ears, { state: () => ready });
  await app.page.reload();
  return app;
};

it("a planned meeting is listed and can be cancelled", async () => {
  const { page, api, ids } = await withEars();
  const startsAt = Date.now() + 86_400_000;
  await api.meetings.add({
    botId: ids.Kit?.botId ?? "",
    title: "Weekly planning",
    url: "https://teams.live.com/meet/9876543210",
    startsAt,
    speaks: false,
  });
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: /Weekly planning/ }).click();
  await settings.getByRole("button", { name: "Cancel this meeting" }).click();
  await settings.getByRole("heading", { name: "No meetings yet" }).waitFor();
  expect(await api.meetings.list()).toEqual([]);
});

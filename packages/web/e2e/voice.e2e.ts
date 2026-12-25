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

it("a meeting is planned for tomorrow and can be cancelled", async () => {
  const { page, api } = await withEars();
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: "Send a bot" }).click();
  await settings.getByRole("textbox", { name: "Meeting link" }).fill("https://example.com/room");
  await settings.getByRole("textbox", { name: "Name" }).fill("Weekly planning");
  await settings.getByRole("radio", { name: "Later" }).check();
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA");
  await settings.locator('input[type="date"]').fill(tomorrow);
  await settings.getByLabel("Time", { exact: true }).fill("10:30");
  const save = settings.locator('button[type="submit"]');
  await save.click();
  await settings.getByText("This is not a Google Meet or Teams link.").waitFor();
  expect(await api.meetings.list()).toEqual([]);
  await settings
    .getByRole("textbox", { name: "Meeting link" })
    .fill("https://meet.google.com/abc-defg-hij");
  await save.click();
  await settings.getByRole("button", { name: /Weekly planning/ }).waitFor();
  const [planned] = await api.meetings.list();
  expect(planned).toMatchObject({
    status: "planned",
    startsAt: new Date(`${tomorrow}T10:30`).getTime(),
  });
  await settings.getByRole("button", { name: /Weekly planning/ }).click();
  await settings.getByRole("button", { name: "Cancel this meeting" }).click();
  await settings.getByRole("heading", { name: "No meetings yet" }).waitFor();
  expect(await api.meetings.list()).toEqual([]);
});

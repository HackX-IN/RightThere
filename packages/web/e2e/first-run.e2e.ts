import { expect, it } from "vitest";
import { composer, log, openApp, openSettings, say, TOKEN } from "./world.ts";

it("the first run leads to a first bot that answers", async () => {
  const { page, api, engine } = await openApp({ bots: [] });
  await page.getByRole("button", { name: "Create your first bot" }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  // One of ours is chosen, so that somebody new only has to agree.
  const name = dialog.getByRole("textbox", { name: "Name" });
  expect(await name.inputValue()).toBe("Scout");
  await dialog.getByRole("button", { name: "Plans your day" }).click();
  expect(await name.inputValue()).toBe("Tempo");
  await dialog.getByRole("button", { name: "Your own idea" }).click();
  // Pressed too early, the button says what is missing.
  await dialog.getByRole("button", { name: "Create" }).click();
  await dialog.getByText("Give your bot a name.").waitFor();
  expect(await api.bots.list()).toEqual([]);
  await dialog.getByRole("textbox", { name: "Name" }).fill("Nova");
  await dialog.getByRole("button", { name: "robot" }).click();
  await dialog.getByRole("button", { name: "Create" }).click();

  await say(page, "Good morning");
  await log(page).getByText("Hello from the bot.").waitFor();
  expect((await api.bots.list()).map(({ name }) => name)).toEqual(["Nova"]);

  // What the owner calls themselves reaches the bot with the next message.
  const settings = await openSettings(page);
  await settings.getByRole("textbox", { name: "What your bots call you" }).fill("Robin");
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect.poll(async () => (await api.owner.get()).name).toBe("Robin");
  await say(page, "Who am I?");
  await expect.poll(() => engine.requests.at(-1)?.system).toContain("Robin");
});

it("a wrong access key opens nothing, and the right one does", async () => {
  const { page } = await openApp({ signedOut: true }, /401/);
  const key = page.getByLabel("Access key");
  await key.fill("not-the-key");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("That key is not right.").waitFor();
  expect(await composer(page).count()).toBe(0);
  await key.fill(TOKEN);
  await page.getByRole("button", { name: "Continue" }).click();
  await composer(page).waitFor();
});

it("signing out closes the app until the key is entered again", async () => {
  const { page } = await openApp();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByLabel("Access key").waitFor();
  expect(await page.evaluate(() => localStorage.getItem("access-key"))).toBeNull();
});

it("the main paths work with the keyboard alone", async () => {
  const { page, api } = await openApp({ bots: ["Kit", "Mira"] });
  const { keyboard } = page;
  await composer(page).focus();
  await keyboard.type("Typed by hand");
  await keyboard.press("Shift+Enter");
  await keyboard.type("in two lines");
  await keyboard.press("Enter");
  await log(page).getByText("Hello from the bot.").waitFor();
  const [first] = await api.threads.list();
  const { messages } = await api.messages.list({ threadId: first?.id ?? "" });
  expect(messages[0]?.text).toBe("Typed by hand\nin two lines");

  // Search finds a chat and a page of the settings, and Escape goes back.
  await keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog", { name: "Search" }).waitFor();
  await keyboard.type("Mira");
  await page.getByRole("option", { name: "Mira" }).waitFor();
  // Enter takes the marked row, which moves to Mira a moment after the list does.
  await page.getByRole("option", { name: "Mira", selected: true }).waitFor();
  await keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Message Mira" }).waitFor();
  await keyboard.press("ControlOrMeta+k");
  // Typed only once the box has the focus: keys that arrive sooner are lost.
  await page.getByRole("dialog", { name: "Search" }).locator("input:focus").waitFor();
  await keyboard.type("Backup");
  await page.getByRole("option", { name: "Backup", selected: true }).waitFor();
  await keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Backup" }).waitFor();
  await keyboard.press("Escape");
  await expect.poll(() => page.getByRole("dialog").count()).toBe(0);

  // Words inside a message open its chat, although no name has them.
  await keyboard.press("ControlOrMeta+k");
  await keyboard.type("typed by hand");
  await page.getByRole("option", { name: "Typed by hand" }).waitFor();
  await keyboard.press("Enter");
  await log(page).getByText("Typed by hand").waitFor();
  await expect.poll(() => page.getByRole("dialog").count()).toBe(0);

  // The menu opens, moves and gives the focus back.
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.focus();
  await keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Settings" }).waitFor();
  await keyboard.press("ArrowDown");
  await keyboard.press("Escape");
  await expect.poll(() => menu.evaluate((node) => node === document.activeElement)).toBe(true);
});

it("fits a narrow phone", async () => {
  const { page } = await openApp({ bots: ["Kit", "Mira"], width: 320, height: 640 });
  await say(page, `A word that is far too long: ${"x".repeat(120)}`);
  await log(page).getByText("Hello from the bot.").waitFor();
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBe(0);

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: /^Mira / }).click();
  await page.getByRole("combobox", { name: "Message Mira" }).waitFor();
  await page.getByRole("button", { name: "Open navigation" }).click();
  const settings = await openSettings(page);
  await settings.waitFor();
  expect(await overflow()).toBe(0);
});

it("a first bot can be made before the list of models has arrived", async () => {
  const { page, api } = await openApp({ bots: [] });
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route("**/rpc/engines/models", async (route) => {
    await arrived;
    await route.continue();
  });
  await page.getByRole("button", { name: "Create your first bot" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Pip");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  expect(await api.bots.list()).toHaveLength(0);
  expect(await page.getByText("Choose a model.").count()).toBe(0);
  arrive();
  await composer(page).waitFor();
  expect(await api.bots.list()).toMatchObject([{ name: "Pip" }]);
});

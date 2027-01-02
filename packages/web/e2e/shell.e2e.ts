import { expect, it } from "vitest";
import { composer, log, openApp, openPage, openSettings, type Page, say } from "./world.ts";

const chats = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const more = async (page: Page, name: string, action: string) => {
  await chats(page).getByText(name, { exact: true }).first().hover();
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
};
const isOpen = (page: Page, name: string) =>
  page.getByRole("combobox", { name: `Message ${name}` }).waitFor();

it("a chat is renamed, pinned and unpinned, also in the narrow list", async () => {
  const { page } = await openApp({ bots: ["Kit", "Ada"] });
  await more(page, "Ada", "Rename chat");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Travel plans");
  await dialog.getByLabel("Name").press("Enter");
  await chats(page).getByText("Travel plans").waitFor();

  await more(page, "Ada", "Pin");
  await page.reload();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const pinned = chats(page).getByRole("button", { name: "Ada", exact: true });
  await pinned.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unpin" }).click();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await more(page, "Ada", "Pin");
});

it("deleting another chat leaves the open one where it is", async () => {
  const { page, ids, api } = await openApp({ bots: ["Kit", "Ada", "Bo"] });
  await chats(page).getByText("Kit", { exact: true }).click();
  await isOpen(page, "Kit");
  // The newest chat is the one that opens when the open one is gone.
  await api.messages.send({ threadId: ids.Bo?.threadId ?? "", text: "Hi" });
  await chats(page).getByText("Hello from the bot.").waitFor();
  await more(page, "Ada", "Delete chat");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete chat" }).click();
  await page.getByRole("alertdialog").waitFor({ state: "detached" });
  await expect.poll(() => page.url()).toContain(ids.Kit?.threadId);
  await isOpen(page, "Kit");

  await more(page, "Kit", "Delete chat");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete chat" }).click();
  await isOpen(page, "Bo");
  expect(await api.threads.list()).toHaveLength(1);
});

it("a group is made from two bots, and a bot is renamed and deleted", async () => {
  const { page, api } = await openApp({ bots: ["Kit", "Ada"] });
  await composer(page).waitFor();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("option", { name: "New group chat" }).click();
  const panel = page.getByRole("complementary").last();
  await panel.getByRole("textbox").first().fill("Weekend");
  await panel.getByText("Kit", { exact: true }).click();
  await panel.getByText("Ada", { exact: true }).click();
  await panel.getByRole("button", { name: /^Create/ }).click();
  await expect
    .poll(async () => (await api.threads.list()).map(({ kind }) => kind))
    .toContain("group");
  // The server has the group before the app opens it, and that would cover the chat chosen next.
  await isOpen(page, "Weekend");

  await chats(page).getByText("Kit", { exact: true }).first().click();
  await isOpen(page, "Kit");
  await page.getByRole("button", { name: "Bot details" }).click();
  await page.getByRole("button", { name: "Edit name, Kit" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Kim");
  await page.getByRole("textbox", { name: "Name" }).press("Enter");
  await isOpen(page, "Kim");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: /^Delete (Kim|bot)/ }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Delete/ })
    .click();
  await expect.poll(async () => (await api.bots.list()).map(({ name }) => name)).toEqual(["Ada"]);
  await page.getByRole("main").waitFor();
});

it("the app goes on when the computer loses its internet connection", async () => {
  const { page } = await openApp();
  await composer(page).waitFor();
  await page.evaluate(() => dispatchEvent(new Event("offline")));
  await say(page, "Are you there?");
  await log(page).getByText("Hello from the bot.").waitFor();
});

it("shortcuts work on a keyboard with other letters", async () => {
  const { page } = await openApp();
  await composer(page).waitFor();
  const press = (key: string, code: string) =>
    page.evaluate(
      (init) => {
        const mac = navigator.platform.startsWith("Mac");
        dispatchEvent(new KeyboardEvent("keydown", { ...init, ctrlKey: !mac, metaKey: mac }));
      },
      { key, code },
    );
  await press("л", "KeyK");
  await page.getByPlaceholder("Search chats, messages and settings").waitFor();
  await press("л", "KeyK");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await press("и", "KeyB");
  await page.getByRole("button", { name: "Expand sidebar" }).waitFor();
});

it("two windows show the same chats and messages", async () => {
  const world = await openApp({ bots: ["Kit"] });
  const other = await openPage(world);
  await composer(other).waitFor();
  await say(world.page, "Written in the first window");
  await log(other).getByText("Written in the first window").waitFor();
  await log(other).getByText("Hello from the bot.").waitFor();
  await more(other, "Kit", "Rename chat");
  await other.getByRole("dialog").getByLabel("Name").fill("From the second");
  await other.getByRole("dialog").getByLabel("Name").press("Enter");
  await chats(world.page).getByText("From the second").waitFor();
});

it("the look stays after a reload", async () => {
  const { page } = await openApp();
  const settings = await openSettings(page, "General");
  await settings.getByLabel("Appearance").click();
  await page.getByRole("option", { name: "Light" }).click();
  const look = () => page.evaluate(() => document.documentElement.dataset.theme);
  await expect.poll(look).toBe("light");
  await page.reload();
  await expect.poll(look).toBe("light");
});

it("the panels of a group take turns beside the chat", async () => {
  const { page, api, ids } = await openApp({ bots: ["Kit", "Ada"] });
  const botIds = [ids.Kit?.botId ?? "", ids.Ada?.botId ?? ""];
  const { id } = await api.threads.create({ title: "Weekend", botIds });
  await page.goto(`${page.url().split("#")[0]}#/chat/${id}`);
  for (const _ of [1, 2]) {
    await page.getByRole("button", { name: "Group details" }).click();
    await page.getByText("Members (2)").waitFor();
    await page.getByRole("button", { name: "Live work" }).click();
    await page.getByRole("heading", { name: "Live work" }).waitFor();
  }
});

it("a mistake while drawing says so instead of leaving an empty window", async () => {
  const { page } = await openApp({}, /./);
  await composer(page).waitFor();
  // What a newer or broken server could answer.
  await page.route("**/rpc/threads/list", (route) =>
    route.fulfill({ json: { json: [{ id: "x", kind: "direct" }] } }),
  );
  await page.reload();
  await page.getByRole("alert").getByText("This window stopped working").waitFor();
  await page.unroute("**/rpc/threads/list");
  await page.getByRole("button", { name: "Open it again" }).click();
  await composer(page).waitFor();
});

it("a phone says that the server is away, and the search does not claim to have looked", async () => {
  const { page, close } = await openApp({ width: 375, height: 780 }, /ERR_|Failed to (load|fetch)/);
  await composer(page).waitFor();
  await close();
  await page.getByRole("main").waitFor();
  await page.getByText("Reconnecting…").locator("visible=true").waitFor();
  await composer(page).fill("Not lost");
  await composer(page).press("Enter");
  expect(await composer(page).inputValue()).toBe("Not lost");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search chats, messages and settings").fill("zebra");
  await page.getByText("Could not search your messages").waitFor();
});

it("the list behind the plus button finds bots by their name only", async () => {
  const { page } = await openApp({ bots: ["Kit", "Zoe", "Otto"] });
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const options = page.getByRole("option");
  await expect.poll(() => options.count()).toBe(5);
  // Every identifier has letters from a to f and digits in it.
  await page.getByLabel("Search bots").fill("e");
  await expect.poll(() => options.allInnerTexts()).toEqual(["New bot", "New group chat", "Zoe"]);
  await page.getByLabel("Search bots").fill("zo");
  await page.keyboard.press("Enter");
  await isOpen(page, "Zoe");
});

it("a bot wears a drawn avatar, and it is still there after a restart of the page", async () => {
  const { page, api } = await openApp();
  await page.getByRole("button", { name: "Bot details" }).click();
  const change = page.getByRole("button", { name: "Change how it looks" });
  await change.click();
  await page.getByRole("button", { name: "Thumbs" }).click();
  await page.getByRole("button", { name: "Avatar 2" }).click();
  await expect.poll(async () => (await api.bots.list())[0]?.avatar).toMatch(/:thumbs:[a-z0-9]+$/);
  await page.reload();
  await page.locator('.drawn-avatar img[src^="data:image/svg+xml"]').first().waitFor();
});

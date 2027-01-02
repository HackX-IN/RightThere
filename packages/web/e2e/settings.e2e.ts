import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { addBuiltins } from "../../server/src/tool-settings.ts";
import type { LockState } from "../../server/src/vault-lock.ts";
import { log, mailbox, openApp, openSettings, say } from "./world.ts";

it("every page of the settings opens without an error", async () => {
  const { page } = await openApp();
  const settings = await openSettings(page);
  const pages = settings.getByRole("navigation", { name: "Settings" }).getByRole("button");
  await pages.first().waitFor();
  const names = await pages.allTextContents();
  expect(names.length).toBeGreaterThan(12);
  for (const name of names) {
    await settings.getByRole("button", { name, exact: true }).click();
    await page
      .getByRole("dialog", { name })
      .getByRole("heading", { name, level: 2 })
      .first()
      .waitFor();
    expect(await settings.getByText(/Could not load/).count()).toBe(0);
  }
});

it("the owner adds and removes a memory, and the bot knows it in between", async () => {
  const { page, engine, api, ids } = await openApp();
  await page.getByRole("button", { name: "Bot details" }).click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await panel.getByRole("tab", { name: "Memory" }).click();
  await panel.getByRole("button", { name: "Add a memory" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Drinks tea, never coffee");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Save|Add/ })
    .click();
  await panel.getByText("Drinks tea, never coffee").waitFor();
  await say(page, "Order me a drink");
  await expect.poll(() => engine.requests.at(-1)?.prompt).toContain("Drinks tea, never coffee");
  await panel.getByRole("button", { name: "Forget: Drinks tea, never coffee" }).click();
  await expect.poll(() => panel.getByText("Drinks tea, never coffee").count()).toBe(0);
  expect(await api.memories.list({ botId: ids.Kit?.botId ?? "" })).toEqual([]);
});

it("a new skill is off until the owner turns it on for a bot", async () => {
  const { page, engine } = await openApp();
  await page.getByRole("button", { name: "Skills", exact: true }).click();
  const skills = page.getByRole("dialog", { name: "Skills" });
  await skills.getByRole("button", { name: "New skill" }).click();
  await skills.getByRole("textbox", { name: "Name" }).fill("Weekly report");
  await skills.getByRole("textbox", { name: "When to use it" }).fill("For a summary of the week");
  await skills.getByRole("textbox", { name: "Instructions" }).fill("Three points, best first.");
  await skills.getByRole("button", { name: "Save" }).click();
  await skills.getByText("Weekly report").first().waitFor();
  await skills.getByRole("button", { name: "Close skills" }).click();
  await say(page, "First");
  await expect.poll(() => engine.requests.length).toBe(1);
  expect(engine.requests[0]?.system).not.toContain("Three points, best first.");

  await page.getByRole("button", { name: "Bot details" }).click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("switch", { name: "Weekly report" }).click();
  await expect
    .poll(() => page.getByRole("switch", { name: "Weekly report" }).isChecked())
    .toBe(true);
  await say(page, "Second");
  await expect.poll(() => engine.requests.at(-1)?.system).toContain("Three points, best first.");
});

it("a key is deleted after a question in its row, and Escape takes back only the question", async () => {
  const { page, api } = await openApp();
  await api.secrets.set({ name: "weather.key", value: "made-up" });
  await api.secrets.set({ name: "maps.key", value: "made-up" });
  const settings = await openSettings(page, "Vault");
  const trash = settings.getByRole("button", { name: "Delete weather.key" });
  const question = settings.getByRole("group", { name: "Delete weather.key?" });
  const cancel = question.getByRole("button", { name: "Cancel" });
  const focused = (one: typeof trash) =>
    expect.poll(() => one.evaluate((element) => element === document.activeElement)).toBe(true);

  await trash.focus();
  await page.keyboard.press("Enter");
  await focused(cancel);
  expect(await page.getByRole("alertdialog").count()).toBe(0);
  await page.keyboard.press("Escape");
  await question.waitFor({ state: "detached" });
  await focused(trash);
  expect(await api.secrets.names()).toHaveLength(2);

  await page.keyboard.press("Enter");
  await question.getByRole("button", { name: "Delete key" }).click();
  await trash.waitFor({ state: "detached" });
  expect(await api.secrets.names()).toEqual(["maps.key"]);
  await focused(settings.getByRole("button", { name: "Delete maps.key" }));
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
});

it("a skill is deleted after a question in the same window", async () => {
  const { page, api } = await openApp();
  await api.skills.save({ name: "Weekly report", description: "For the week", body: "Be short." });
  await page.getByRole("button", { name: "Skills", exact: true }).click();
  const skills = page.getByRole("dialog", { name: "Skills" });
  await skills.getByRole("button", { name: /Weekly report/ }).click();
  await skills.getByRole("button", { name: "Delete skill" }).click();
  const question = skills.getByRole("group", { name: "Delete Weekly report?" });
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(await api.skills.list()).toHaveLength(1);
  await skills.getByRole("button", { name: "Delete skill" }).click();
  await question.getByRole("button", { name: "Delete skill" }).click();
  await skills.getByRole("button", { name: "New skill" }).waitFor();
  expect(await api.skills.list()).toEqual([]);
});

it("a schedule is made, paused and started again", async () => {
  const { page, api } = await openApp();
  const settings = await openSettings(page, "Schedules");
  await settings.getByRole("button", { name: "New schedule" }).click();
  await settings.getByRole("textbox", { name: "Name" }).fill("Morning inbox");
  await settings.getByRole("textbox", { name: "What to do" }).fill("Sum up my emails.");
  await settings.getByRole("button", { name: "Sat" }).click();
  await settings.getByRole("button", { name: "Save" }).click();
  const on = settings.getByRole("switch", { name: "Morning inbox is on" });
  await on.waitFor();
  const [made] = await api.schedules.list();
  expect(made).toMatchObject({ task: "Sum up my emails.", rule: { days: [1, 2, 3, 4, 5, 6] } });
  expect(made?.nextAt).toBeGreaterThan(Date.now());
  await on.click();
  await expect.poll(async () => (await api.schedules.list())[0]?.nextAt).toBeNull();
  await on.click();
  await expect.poll(async () => (await api.schedules.list())[0]?.nextAt).not.toBeNull();
});

it("a backup is downloaded and brings everything back on another server", async () => {
  const passphrase = "a long enough passphrase";
  const first = await openApp({ bots: ["Kit"] });
  await say(first.page, "Remember this chat");
  await log(first.page).getByText("Hello from the bot.").waitFor();
  const settings = await openSettings(first.page, "Backup");
  await settings.getByLabel("Passphrase", { exact: true }).fill(passphrase);
  const [download] = await Promise.all([
    first.page.waitForEvent("download"),
    settings.getByRole("button", { name: "Download backup" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^rightthere-.*\.backup$/);
  const file = { name: "my.backup", mimeType: "", buffer: await readFile(await download.path()) };
  expect(file.buffer.includes("Remember this chat")).toBe(false);

  const second = await openApp({ bots: ["Otto"] }, /409/);
  const other = await openSettings(second.page, "Backup");
  await other.locator('input[type="file"]').setInputFiles(file);
  const restore = async (words: string) => {
    await other.getByLabel("Its passphrase", { exact: true }).fill(words);
    await other.getByRole("button", { name: "Restore", exact: true }).click();
    await other
      .getByRole("group", { name: "Replace everything with this backup?" })
      .getByRole("button", { name: "Replace everything" })
      .click();
  };
  await restore("not the right passphrase");
  await other.getByRole("alert").waitFor();
  expect((await second.api.bots.list()).map(({ name }) => name)).toEqual(["Otto"]);
  await restore(passphrase);
  await expect
    .poll(async () => (await second.api.bots.list()).map(({ name }) => name))
    .toEqual(["Kit"]);
  // The page starts again by itself with what was brought back.
  await log(second.page).getByText("Remember this chat").waitFor();
});

it("a document is added to a bot's library and removed again", async () => {
  const { page } = await openApp({ bots: ["Kit"] });
  await page.getByRole("button", { name: "Bot details" }).click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await panel.getByRole("tab", { name: "Library" }).click();
  await panel
    .locator('input[aria-label="Documents to add"]')
    .setInputFiles({ name: "facts.md", mimeType: "text/markdown", buffer: Buffer.from("Milk") });
  await panel.getByRole("button", { name: "Remove facts.md" }).click();
  // Removing is asked about first.
  await panel.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => panel.getByText("facts.md").count()).toBe(0);
});

it("the owner draws a flow, sees its address once, and a call runs the bots in turn", async () => {
  const { page, api, app } = await openApp({
    reply: async function* () {
      yield "The build broke.";
    },
  });
  const settings = await openSettings(page, "Triggers");
  await settings.getByRole("button", { name: "Start from scratch" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Builds");
  await page.getByText("A program calls a web address").click();
  // Saving too early opens the node that still needs something.
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("textbox", { name: "What to do" }).fill("Tell me what broke.");
  await page.getByRole("button", { name: "Condition" }).click();
  await page.getByRole("textbox", { name: "It mentions one of these words" }).fill("failed");
  await page.getByRole("button", { name: "Next bot" }).click();
  await page.getByRole("textbox", { name: "What to do" }).fill("Now suggest a fix.");
  await page.getByRole("button", { name: "Save" }).click();

  const address = await settings.locator("code").textContent();
  await settings.getByRole("button", { name: "Done" }).click();
  expect(await settings.locator("code").count()).toBe(0);
  const answer = await app.request(new URL(address ?? "").pathname, {
    method: "POST",
    body: "Build 7 failed",
    headers: { host: new URL(address ?? "").host },
  });
  expect(answer.status).toBe(202);
  const [trigger] = await api.triggers.list();
  await expect
    .poll(async () => (await api.triggers.runs({ id: trigger?.id ?? "" }))[0]?.status)
    .toBe("done");

  await settings.getByRole("button", { name: /^Builds/ }).click();
  await page.getByRole("listitem").getByRole("button", { name: "Open" }).click();
  await log(page).getByText("Now suggest a fix.").waitFor();
  await log(page).getByText("The build broke.").first().waitFor();
  await log(page).getByText("What arrived").click();
  await log(page).getByText("Build 7 failed").waitFor();
});

it("the owner adds a project folder, sees what bots will see, and removes it", async () => {
  const { page } = await openApp({
    reply: async function* () {
      yield "Fine.";
    },
  });
  const settings = await openSettings(page, "Projects");
  await settings.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "Folder" }).fill(`${process.cwd()}/packages/server`);
  await page.getByRole("textbox", { name: "Name" }).fill("This repo");
  await page.getByRole("button", { name: "Save" }).click();
  await settings.getByRole("button", { name: /This repo/ }).click();
  await page.getByText("What your bots see").waitFor();
  await page.getByText("flowchart TD").waitFor();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await settings.getByText("No projects yet").waitFor();
});

it("the owner adds the bots' Google account for meetings, and removes it", async () => {
  const state = { signingIn: false, added: false, name: "" };
  const account = {
    signedIn: () => state.added,
    state: () => state,
    signIn: async () => {
      state.signingIn = true;
    },
    remove: async () => void Object.assign(state, { added: false, name: "" }),
  };
  const { page } = await openApp({ parts: { account } });
  const settings = await openSettings(page, "Meetings");
  await settings.getByRole("button", { name: "Add account" }).click();
  await settings.getByText("Sign in in the Chrome window").waitFor();
  Object.assign(state, { signingIn: false, added: true, name: "sam.bot@example.com" });
  await settings.getByText("sam.bot@example.com").waitFor();
  await settings.getByRole("button", { name: "Remove the account" }).click();
  await settings.getByRole("button", { name: "Remove", exact: true }).click();
  await settings.getByRole("button", { name: "Add account" }).waitFor();
});

it("a ready workflow is tried at once, and shows how far each bot is", async () => {
  const { page, api } = await openApp({
    bots: ["Kit", "Lea"],
    reply: async function* () {
      yield "Short version.";
    },
  });
  const settings = await openSettings(page, "Triggers");
  await settings.getByRole("button", { name: "Start from scratch" }).click();
  await page.getByText("A program calls a web address").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Builds");
  await page.getByRole("button", { name: /^Then: Kit/ }).click();
  await page.getByRole("textbox", { name: "What to do" }).fill("Sum it up.");
  await page.getByRole("button", { name: "Next bot" }).click();
  await page.getByRole("combobox", { name: "Bot" }).click();
  await page.getByRole("option", { name: "Lea" }).click();
  await page.getByRole("textbox", { name: "What to do" }).fill("Suggest a fix.");
  // The second bot goes first now.
  await page.getByRole("button", { name: "Move up" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await settings.getByRole("button", { name: "Done" }).click();
  await settings.getByRole("button", { name: /^Builds/ }).click();
  await page.getByRole("button", { name: "Try it now" }).click();
  await expect.poll(() => page.getByRole("img", { name: "Done" }).count()).toBe(3);
  const [trigger] = await api.triggers.list();
  expect(trigger).toMatchObject({ task: "Suggest a fix.", steps: [{ task: "Sum it up." }] });
  expect(trigger?.last).toMatchObject({ status: "done", step: 1 });

  await page.getByRole("button", { name: "Cancel" }).click();
  await settings.getByRole("button", { name: "New trigger" }).click();
  await settings.getByRole("button", { name: /^Brief me before meetings/ }).click();
  await page.getByText("30 minutes before an event").waitFor();
  expect(await page.getByRole("textbox", { name: "Name" }).inputValue()).toBe(
    "Brief me before meetings",
  );
});

it("a trigger watches a web page, after it was told which one", async () => {
  const { page, api } = await openApp({
    parts: { fetch: async () => new Response("<p>Sold out</p>") },
  });
  const settings = await openSettings(page, "Triggers");
  await settings.getByRole("button", { name: "Start from scratch" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Shop");
  await page.getByText("A web page or feed changes").click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("alert").getByText("Give the address of the page.").first().waitFor();
  await page.getByRole("textbox", { name: "Address" }).fill("https://shop.example/bike");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("textbox", { name: "What to do" }).fill("Tell me.");
  await page.getByRole("button", { name: "Save" }).click();
  await settings.getByText("Change at shop.example/bike").waitFor();
  expect((await api.triggers.list())[0]).toMatchObject({
    kind: "page",
    query: "https://shop.example/bike",
  });
});

it("a model that failed the tool tests is marked before the owner picks it", async () => {
  const { page } = await openApp();
  const note = "Unreliable with tools: passed 3 of 11 tool tests on 2026-12-30";
  await page.route("**/rpc/engines/models", async (route) => {
    const response = await route.fetch();
    const answer = await response.json();
    const haiku = answer.json.find(({ id }: { id: string }) => id === "haiku");
    haiku.tools = { text: note, warns: true };
    await route.fulfill({ response, json: answer });
  });
  await page.reload();
  await page.getByRole("button", { name: "Model: Sonnet 5.5" }).click();
  const marked = page.getByRole("menuitem", { name: /Haiku 5\.5/ });
  await marked.waitFor();
  expect(await marked.getByLabel(note).count()).toBe(1);
  const sonnet = page.getByRole("menuitem", { name: /Sonnet 5\.5/ });
  expect(await sonnet.getAttribute("title")).toContain("Not measured with tools yet");
  expect(await sonnet.getByLabel(/Unreliable/).count()).toBe(0);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});

it("the owner says which programs one bot may never use", async () => {
  const askApps = async () => ({ programs: [{ name: "Calculator", id: "calc!App" }] });
  const { page, api, db, toolbox } = await openApp({
    bots: ["Kit", "Ada"],
    source: { ...mailbox(), list: async () => [] },
    parts: { askApps },
  });
  await addBuiltins(db, toolbox, ["apps"]);
  const settings = await openSettings(page, "Connectors");
  await settings.getByRole("button", { name: "Manage Programs" }).click();
  const box = page.getByRole("combobox", { name: "Program to add" });
  await box.fill("calculator");
  await box.press("Enter");
  const remove = page.getByRole("button", { name: "Take Calculator off the list" });
  await remove.waitFor();
  const never = async () =>
    Object.fromEntries((await api.bots.list()).map((bot) => [bot.name, bot.never]));
  expect(await never()).toEqual({ Kit: [{ name: "Calculator", id: "calc!App" }], Ada: [] });
  await page.getByRole("combobox", { name: "Bot that may not use them" }).click();
  await page.getByRole("option", { name: "Ada" }).click();
  await expect.poll(() => remove.count()).toBe(0);
  await page.getByRole("combobox", { name: "Bot that may not use them" }).click();
  await page.getByRole("option", { name: "Kit" }).click();
  await remove.click();
  await expect.poll(never).toEqual({ Kit: [], Ada: [] });
});

it("the owner's sentence becomes a rule only after they read it and save it", async () => {
  const { page, api } = await openApp({
    reply: async function* () {
      yield '{"limit":"never","does":["send"],"words":["rent@example.com"]}';
    },
  });
  const dialog = await openSettings(page, "Connectors");
  const field = dialog.getByRole("textbox", { name: "New rule" });
  await field.fill("Never email my landlord");
  await dialog.getByRole("button", { name: "Check" }).click();
  await dialog.getByText("Never allow sending that mentions “rent@example.com”").waitFor();
  expect(await api.rules.list()).toEqual([]);
  // Other words are another rule, so the old answer goes.
  await field.fill("Never email my landlord!");
  await expect.poll(() => dialog.getByRole("button", { name: "Save this rule" }).count()).toBe(0);
  await dialog.getByRole("button", { name: "Check" }).click();
  await dialog.getByRole("button", { name: "Save this rule" }).click();
  await dialog.getByRole("button", { name: "Remove the rule Never email my landlord!" }).click();
  await expect.poll(() => api.rules.list()).toEqual([]);
});

it("the app is usable while the keychain waits for the owner, and can ask again", async () => {
  const lock = { state: "asking" as LockState, open: async () => {} };
  const { page, events } = await openApp({ parts: { vaultLock: lock } });
  const show = (state: LockState) => {
    lock.state = state;
    events.changed();
  };
  await page.getByText("Your computer is asking you something").waitFor();
  expect(await page.getByRole("button", { name: "Ask again" }).count()).toBe(0);
  await say(page, "Are you there?");
  await log(page).getByText("Hello from the bot.").first().waitFor();

  show("refused");
  lock.open = async () => show("open");
  await page.getByRole("button", { name: "Ask again" }).click();
  await expect.poll(() => page.getByText("Your saved keys are locked").count()).toBe(0);
});

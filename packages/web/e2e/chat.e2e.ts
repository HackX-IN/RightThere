import { join } from "node:path";
import { expect, it } from "vitest";
import {
  asked,
  composer,
  folder,
  log,
  type Options,
  openApp,
  openPage,
  say,
  serveWorld,
  untilAborted,
} from "./world.ts";

/** Lets a test decide when a reply goes on. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

it("a reply appears while it is written, and can be stopped", async () => {
  const next = gate();
  const { page } = await openApp({
    reply: async function* (_request, signal) {
      yield "The first half";
      await next.opened;
      yield ", and a bit more";
      await untilAborted(signal);
    },
  });
  await say(page, "Tell me a long story");
  await log(page).getByText("The first half", { exact: true }).waitFor();
  next.open();
  await log(page).getByText("The first half, and a bit more", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await log(page).getByText("Stopped").waitFor();
  expect(await log(page).getByText("The first half, and a bit more").count()).toBe(1);
  expect(await page.getByRole("button", { name: "Stop", exact: true }).count()).toBe(0);
});

it("a failed reply says so and works on the second try", async () => {
  let tries = 0;
  const { page, engine } = await openApp({
    reply: async function* () {
      tries += 1;
      if (tries === 1) {
        yield "Half of the first";
        throw new Error("secret detail");
      }
      yield "All of the second";
    },
  });
  await say(page, "Please try");
  const problem = log(page).getByRole("alert");
  await problem.getByText(/could not reply/).waitFor();
  expect(await page.getByText("secret detail").count()).toBe(0);
  await problem.getByRole("button", { name: "Try again" }).click();
  await log(page).getByText("All of the second").waitFor();
  expect(await log(page).getByText("Half of the first").count()).toBe(0);
  expect(engine.requests).toHaveLength(2);
});

it("only the bots that were named answer in a group", async () => {
  const { page } = await openApp({
    bots: ["Kit", "Mira", "Otto"],
    reply: async function* ({ prompt }) {
      yield `${asked(prompt).bot} is here`;
    },
  });
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("option", { name: "New group chat" }).click();
  const panel = page.getByRole("complementary", { name: "Details" });
  await panel.getByRole("textbox", { name: "Name" }).fill("The team");
  for (const name of ["Kit", "Mira", "Otto"]) await panel.getByRole("checkbox", { name }).click();
  await panel.getByRole("button", { name: "Create group" }).click();

  const box = page.getByRole("combobox", { name: "Message The team" });
  await box.click();
  await page.keyboard.type("@Mi");
  await page.getByRole("option", { name: /Mira/ }).waitFor();
  await page.keyboard.press("Enter");
  await page.keyboard.type("what do you think?");
  await page.keyboard.press("Enter");
  await log(page).getByText("Mira is here").waitFor();
  await expect.poll(() => page.getByRole("button", { name: "Stop", exact: true }).count()).toBe(0);
  expect(
    await log(page)
      .getByText(/(Kit|Otto) is here/)
      .count(),
  ).toBe(0);
});

it("the page comes back by itself after the server restarts", async () => {
  const options: Options = { path: join(await folder(), "data.db") };
  const { page, port, close } = await openApp(options, /ERR_|Failed to (load|fetch)/);
  await say(page, "Before");
  await log(page).getByText("Hello from the bot.").waitFor();
  await close();
  await page.getByText("Reconnecting…").first().waitFor();
  const second = await serveWorld(options, port);
  try {
    await expect.poll(() => page.getByText("Reconnecting…").count(), { timeout: 15_000 }).toBe(0);
    await say(page, "After");
    await expect.poll(() => log(page).getByText("Hello from the bot.").count()).toBe(2);
    // A second window sees the same chat.
    const other = await openPage(second, options, /ERR_/);
    await log(other).getByText("After", { exact: true }).waitFor();
    await composer(other).waitFor();
  } finally {
    await second.close();
  }
});

it("offers the models of every connected provider and of no other", async () => {
  const { page, engine, engines, api } = await openApp();
  Object.assign(engines, {
    local: Object.assign(Object.create(engine), {
      models: async () => [{ id: "llama3.3:70b", label: "llama3.3:70b" }],
    }),
    openai: Object.assign(Object.create(engine), {
      status: async () => ({ state: "signed_out" as const }),
      models: async () => [{ id: "gpt-secret", label: "Not connected" }],
    }),
  });
  await page.reload();
  await page.getByRole("button", { name: "Model: Sonnet 5.5" }).click();
  const item = (name: string) => page.getByRole("menuitem", { name });
  await item("Effort").click();
  await item("Extra").click();
  await expect.poll(async () => (await api.bots.list())[0]?.effort).toBe("xhigh");
  await page.getByRole("button", { name: "Model: Sonnet 5.5" }).click();
  await item("More models").click();
  await item("Opus 5").waitFor();
  expect(await page.getByText("Not connected").count()).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Model: Sonnet 5.5" }).click();
  await item("Local model").click();
  await item("llama3.3:70b").click();
  await page.getByRole("button", { name: "Model: llama3.3:70b" }).waitFor();
  expect((await api.bots.list())[0]).toMatchObject({
    engine: "local",
    model: "llama3.3:70b",
    effort: null,
  });
});

it("a photo and a PDF reach the bot, and stay in the chat", async () => {
  const { page, engine } = await openApp();
  const add = page.getByRole("button", { name: "Add to message" });
  await add.click();
  await page.getByRole("menuitem", { name: "Camera" }).click();
  await page.getByRole("button", { name: "Take the photo" }).click();
  await page.getByRole("button", { name: "Use photo" }).click();
  await page.locator('input[aria-label="Files"]').setInputFiles([
    { name: "Plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF") },
    { name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("Bring milk") },
  ]);
  const added = page.getByRole("list", { name: "Added to this message" });
  await expect.poll(() => added.getByRole("listitem").count()).toBe(3);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await log(page).getByText("Hello from the bot.").waitFor();
  expect(await added.count()).toBe(0);
  const sent = engine.requests[0]?.files ?? [];
  expect(sent.map(({ name, type }) => [name, type])).toEqual([
    ["Photo.jpg", "image/jpeg"],
    ["Plan.pdf", "application/pdf"],
  ]);
  // The words of a text file go to the model marked as outside text, not as the owner's words.
  expect(engine.requests[0]?.prompt).toMatch(/<outside-\w+ from="notes.md">\nBring milk/);

  await page.reload();
  await log(page).getByRole("button", { name: "Open Photo.jpg" }).click();
  await page.getByRole("dialog").getByRole("img", { name: "Photo.jpg" }).waitFor();
  await page.keyboard.press("Escape");
  await log(page).getByRole("button", { name: "Save Plan.pdf" }).waitFor();
});

it("a file that nobody can read is refused, and one can be taken out again", async () => {
  const { page, engine } = await openApp();
  const files = page.locator('input[aria-label="Files"]');
  await files.setInputFiles({
    name: "app.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([1, 0, 2]),
  });
  await page
    .getByText("app.bin cannot be read. Photos, PDFs, text, Word and Excel files work.")
    .waitFor();
  await files.setInputFiles({
    name: "Plan.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await page.getByRole("button", { name: "Remove Plan.pdf" }).click();
  expect(await page.getByRole("button", { name: "Send", exact: true }).isDisabled()).toBe(true);
  expect(engine.requests).toHaveLength(0);
});

it("a bot can be told from the chat to ask before every tool", async () => {
  const { page } = await openApp();
  const add = page.getByRole("button", { name: "Add to message" });
  await add.click();
  await page.getByRole("menuitem", { name: /Permission My rules/ }).click();
  await page.getByRole("menuitemradio", { name: /^Always ask/ }).click();
  await page.reload();
  await add.click();
  await page.getByRole("menuitem", { name: /Permission Always ask/ }).waitFor();
});

it("writes a reply again and lets the last message be changed", async () => {
  const { page, engine, settled, ids } = await openApp({ bots: ["Kit"] });
  await say(page, "first words");
  await log(page).getByText("Hello from the bot.").waitFor();
  await page.getByRole("button", { name: "Regenerate" }).click();
  // The old text is still there at first, so wait for the second reply to be asked for and end.
  await expect.poll(() => engine.requests.length).toBe(2);
  await settled(ids.Kit?.threadId ?? "");
  await log(page).getByText("Hello from the bot.").waitFor();
  await log(page).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Your message" }).fill("better words");
  await page.getByRole("textbox", { name: "Your message" }).press("Enter");
  await log(page).getByText("better words").waitFor();
  await expect.poll(() => log(page).getByText("first words").count(), { timeout: 10_000 }).toBe(0);
});

it("files dragged over the window show where they go, and land in the message", async () => {
  const { page } = await openApp();
  await page.getByRole("combobox", { name: "Message Kit" }).waitFor();
  const drag = (type: string, count: number) =>
    page.evaluate(
      ([type, count]) => {
        const dataTransfer = new DataTransfer();
        for (let at = 0; at < Number(count); at++) {
          dataTransfer.items.add(new File(["words"], `note-${at}.txt`, { type: "text/plain" }));
        }
        const event = { dataTransfer, bubbles: true, cancelable: true };
        dispatchEvent(new DragEvent(String(type), event));
      },
      [type, count],
    );
  await drag("dragover", 7);
  await page.getByText("Drop 7 files here for Kit").waitFor();
  await page.getByText("Only the first 5 will fit.").waitFor();
  await drag("dragleave", 7);
  await page.getByText("Drop 7 files here for Kit").waitFor({ state: "detached" });

  await drag("dragover", 1);
  await page.getByText("Drop it here for Kit").waitFor();
  await drag("drop", 1);
  await page.getByText("note-0.txt").waitFor();
  expect(await page.getByText("Drop it here for Kit").count()).toBe(0);
});

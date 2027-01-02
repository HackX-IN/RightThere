import { expect, it } from "vitest";
import { DRAFT_SYSTEM } from "../../server/src/learned.ts";
import type { Asked, Field } from "../../server/src/questions.ts";
import type { AskOwner, ToolSource } from "../../server/src/tool-source.ts";
import { log, mailbox, type Options, openApp, say } from "./world.ts";

async function withMail(allowed?: RegExp) {
  const source = mailbox();
  const reply: Options["reply"] = async function* ({ tools, prompt }) {
    if (prompt.includes("Sent.")) return yield "Ana knows.";
    if (prompt.includes("declined by the owner")) return yield "Then I leave it.";
    await tools?.call("mail_send_email", { to: "ana@example.com" });
    yield "It is ready.";
  };
  const app = await openApp({ source, reply }, allowed);
  const { api, ids } = app;
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  return { ...app, sent: source.sent };
}

it("an email goes out once, and only after the owner allows it", async () => {
  // The second of two quick clicks is refused.
  const { page, sent, api } = await withMail(/409/);
  await say(page, "Write to Ana");
  const card = page.getByRole("region", { name: "Waiting for your approval" });
  await card.getByText("Send email in Mail: to ana@example.com").waitFor();
  await log(page).getByText("It is ready.").waitFor();
  expect(sent).toEqual([]);
  await card.getByRole("button", { name: "Allow once" }).dblclick();
  await log(page).getByText("Ana knows.").waitFor();
  expect(sent).toEqual([{ to: "ana@example.com" }]);
  expect(await card.count()).toBe(0);
  expect((await api.audit.list({})).map(({ decision }) => decision)).toEqual(["approved", "asked"]);
});

it("a declined email never goes out", async () => {
  const { page, sent, api, settled, ids } = await withMail();
  await say(page, "Write to Ana");
  const card = page.getByRole("region", { name: "Waiting for your approval" });
  const past = card.getByRole("button", { name: "Past activity" });
  // Esc on the button that opens Settings is not an answer, however soon it comes.
  await past.press("Escape");
  await past.click();
  const settings = page.getByRole("dialog");
  await settings.getByText("Asked you").waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => settings.count()).toBe(0);
  await card.getByRole("button", { name: "Deny" }).click();
  await expect.poll(() => card.count()).toBe(0);
  // The bot answers the "Deny" itself, and then the question.
  const replies = log(page).getByText("Then I leave it.");
  await expect.poll(() => replies.count()).toBe(1);
  await say(page, "And now?");
  await expect.poll(() => replies.count()).toBe(2);
  await settled(ids.Kit?.threadId ?? "");
  expect(sent).toEqual([]);
  expect((await api.audit.list({}))[0]?.decision).toBe("declined");
});

it("a page made by a bot runs apart from the app and without network", async () => {
  const html = `<h1>Packing</h1><button onclick="this.textContent='Works'">Try</button><p></p><script>
    const out = document.querySelector("p");
    const tries = [
      () => localStorage.getItem("access-key"),
      () => parent.document.title,
      () => parent.localStorage.length,
      () => document.cookie,
    ].map((attempt) => { try { return "got " + attempt(); } catch { return "blocked"; } });
    fetch(location.origin === "null" ? "http://127.0.0.1:1/" : "/", { mode: "no-cors" })
      .then(() => "got network", () => "blocked")
      .then((last) => { out.textContent = [...tries, last].join(","); });
  </script>`;
  const { page } = await openApp(
    {
      reply: async function* () {
        yield `Here is your list. <artifact kind="html" title="Packing list">${html}</artifact>`;
      },
    },
    /Content Security Policy|Refused to connect|sandboxed/i,
  );
  await say(page, "Make a packing list");
  await page.getByRole("button", { name: "Open Packing list" }).click();
  const frame = page.getByRole("dialog", { name: "Packing list" }).frameLocator("iframe");
  // On a slow machine the page can be drawn anew right after the first press.
  await expect
    .poll(
      async () => {
        const button = frame.getByRole("button", { name: "Try" });
        if (await button.isVisible()) await button.click({ timeout: 1_000 }).catch(() => {});
        return frame.getByRole("button", { name: "Works" }).isVisible();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await expect
    .poll(() => frame.locator("p").textContent())
    .toBe("blocked,blocked,blocked,blocked,blocked");
  await page.keyboard.press("Escape");
});

it("a service asks in the middle of an action, and hears only what the owner sends", async () => {
  const heard: unknown[] = [];
  let ask: AskOwner | undefined;
  const source: ToolSource = {
    ...mailbox(),
    onQuestion: (given) => {
      ask = given;
    },
    call: async (tool, _input, signal, botId = "", _long, threadId = "") => {
      const fields = [
        { name: "from", label: "Send from", hint: "", type: "choice", required: true },
        { name: "copy", label: "Keep a copy", hint: "In Sent.", type: "yesno", required: true },
        { name: "note", label: "Note", hint: "", type: "text", required: false },
      ] satisfies Field[];
      const [from, ...rest] = fields;
      const options = [
        { value: "w", label: "Work" },
        { value: "h", label: "Home" },
      ];
      const about = { threadId, botId, tool };
      const never = new AbortController().signal;
      const message = "Which address do you want to use for Ana?";
      const asked = { kind: "form" as const, message, fields: [{ ...from, options }, ...rest] };
      heard.push(await ask?.(about, asked as Asked, signal ?? never));
      const url = "https://mail.example/confirm?id=7";
      heard.push(await ask?.(about, { kind: "link", message: "Confirm it.", url }, never));
      return { text: "Sent." };
    },
  };
  const { page, api, ids } = await openApp({
    source,
    reply: async function* ({ tools, prompt }) {
      if (prompt.includes("Sent.")) return yield "Ana knows.";
      await tools?.call("mail_send_email", { to: "ana@example.com" });
      yield "It is ready.";
    },
  });
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  await say(page, "Write to Ana");
  await page.getByRole("button", { name: "Allow once" }).click();
  const card = page.getByRole("region", { name: "A question from mail" });
  const send = card.getByRole("button", { name: "Send answer" });
  await card.getByText("Which address do you want to use for Ana?").waitFor();
  expect(await send.isDisabled()).toBe(true);
  await card.getByRole("combobox", { name: "Send from" }).click();
  await page.getByRole("option", { name: "Home" }).click();
  await send.click();
  await card.getByText("mail.example", { exact: true }).waitFor();
  await card.getByRole("button", { name: "Do not answer" }).click();
  await log(page).getByText("Ana knows.").waitFor();
  expect(heard).toEqual([
    { action: "accept", content: { from: "h", copy: false } },
    { action: "decline" },
  ]);
  expect(await card.count()).toBe(0);
});

it("a longer task becomes a skill only after the owner read and saved it", async () => {
  const look = { name: "list_guests", description: "", inputSchema: {}, changes: false };
  const { page, api, ids, engine } = await openApp({
    source: { ...mailbox(), list: async () => [look], call: async () => ({ text: "Ana, Ben" }) },
    reply: async function* ({ system, tools }) {
      if (system === DRAFT_SYSTEM) {
        const body = "Look up the guests first.";
        return yield JSON.stringify({ name: "Guest list", description: "When I plan.", body });
      }
      for (const day of [1, 2, 3]) await tools?.call("mail_list_guests", { day });
      yield "Five guests.";
    },
  });
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId: ids.Kit?.botId ?? "", on: true });
  await api.tools.setRule({ id, tool: "list_guests", rule: "allow" });
  await say(page, "Who comes this week?");
  await log(page).getByText("Save how I did this as a skill?").waitFor();
  await log(page).getByRole("button", { name: "Write it down" }).click();
  const skills = page.getByRole("dialog");
  await skills.getByText("Save this skill?").waitFor();
  expect(await api.skills.list()).toEqual([]);
  await skills.getByRole("textbox", { name: "Instructions" }).fill("Ask for the day first.");
  await skills.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await api.skills.list())[0]?.body).toBe("Ask for the day first.");
  await page.getByRole("button", { name: "Close skills" }).click();
  await say(page, "And now?");
  await expect.poll(() => engine.requests.at(-1)?.system).toContain("Ask for the day first.");
});

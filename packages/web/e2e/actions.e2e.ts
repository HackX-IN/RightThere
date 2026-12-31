import { expect, it } from "vitest";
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
  await say(page, "And now?");
  await log(page).getByText("Then I leave it.").waitFor();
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
  await frame.getByRole("button", { name: "Try" }).click();
  await frame.getByRole("button", { name: "Works" }).waitFor();
  await expect
    .poll(() => frame.locator("p").textContent())
    .toBe("blocked,blocked,blocked,blocked,blocked");
  await page.keyboard.press("Escape");
});

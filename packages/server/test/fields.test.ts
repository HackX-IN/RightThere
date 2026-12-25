import { afterAll, beforeAll, expect, it } from "vitest";
import { checkField } from "../src/browser.ts";
import { launchBrowser } from "../src/chrome.ts";
import { NotStartedError } from "../src/tool-source.ts";

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
let browser: Browser | undefined;
beforeAll(async () => {
  browser = await launchBrowser({ headless: true }).catch(() => undefined);
}, 30_000);
afterAll(() => browser?.close());

it("types only into the field that the owner approved by name", async ({ skip }) => {
  if (!browser) return skip("No Chrome or Edge on this computer.");
  const page = await browser.newPage();
  await page.setContent(`
    <label>Search <input id="a"></label>
    <input id="b" aria-label="Message to Anna" placeholder="Write">
    <span id="n">Amount</span><input id="c" aria-labelledby="n">
    <label for="d">Country</label><select id="d"><option>Norway<option>Peru</select>
    <input id="e">`);
  const check = (id: string, field: string) => checkField(page.locator(`#${id}`), field);
  await check("a", " search ");
  await check("b", "Message to Anna");
  await check("b", "Write");
  await check("c", "Amount");
  await check("d", "Country");
  await check("e", "field without a name");
  for (const [id, field] of [
    ["b", "Search"],
    ["d", "Norway"],
    ["e", "Search"],
    ["a", ""],
  ] as const) {
    await expect(check(id, field), `${id} ${field}`).rejects.toThrow(NotStartedError);
  }
});

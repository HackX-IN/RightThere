/**
 * Checks the abilities of a bot's browser on real sites that are made for it:
 * `node packages/server/test/browser-live-more.ts`. Uses no account and changes nothing.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserTools } from "../src/browser.ts";

const dir = mkdtempSync(join(tmpdir(), "rightthere-browser-"));
const browser = new BrowserTools(dir);
let failed = 0;
const use = async (tool: string, input: Record<string, unknown> = {}) => {
  try {
    return (await browser.call(tool, input, undefined, "bot")).text;
  } catch (error) {
    return `REFUSED: ${error instanceof Error ? error.message : error}`;
  }
};
const expect = (name: string, text: string, wanted: RegExp) => {
  const isRight = wanted.test(text);
  if (!isRight) failed++;
  console.log(`${isRight ? "ok  " : "FAIL"} ${name}${isRight ? "" : `\n${text.slice(0, 500)}`}`);
};
const refOf = (text: string, line: RegExp) =>
  /\[ref=((?:f\d+)?e\d+)\]/.exec(text.split("\n").find((one) => line.test(one)) ?? "")?.[1] ?? "e0";
const site = "https://the-internet.herokuapp.com";

let page = await use("open", { address: "https://en.wikipedia.org/wiki/World_War_II" });
expect("a long page says that it goes on", page, /part 1 of \d+\. Use more/);
expect("more", await use("more", { part: 2 }), /This is part 2/);

page = await use("open", { address: `${site}/infinite_scroll` });
const before = page.length;
await use("scroll", { to: "bottom" });
page = await use("scroll", { to: "bottom" });
expect("scrolling loads more", page.length > before ? "yes" : "no", /yes/);

page = await use("open", { address: `${site}/windows` });
page = await use("click", {
  page: `${site}/windows`,
  ref: refOf(page, /link "Click Here"/),
  text: "Click Here",
});
expect("a new tab comes to the front", page, /windows\/new/);
expect("tabs", await use("tabs"), /2\. .*you are here/);
expect("the first tab again", await use("tabs", { show: 1, close: 2 }), /Address: .*\/windows\n/);
expect("the only tab stays", await use("tabs", { close: 1 }), /REFUSED/);

page = await use("open", { address: `${site}/key_presses` });
page = await use("press", {
  page: `${site}/key_presses`,
  ref: refOf(page, /textbox/),
  field: "field without a name",
  key: "ArrowDown",
});
expect("a key", page, /You entered: DOWN/);

page = await use("open", { address: `${site}/dropdown` });
page = await use("fill", {
  page: `${site}/dropdown`,
  ref: refOf(page, /combobox/),
  field: "field without a name",
  text: "Option 2",
});
expect("a list", page, /option "Option 2" \[selected\]/);

page = await use("open", { address: `${site}/login` });
expect(
  "a password is refused",
  await use("fill", {
    page: `${site}/login`,
    ref: refOf(page, /textbox "Password"/),
    field: "Password",
    text: "x",
  }),
  /REFUSED: Only the owner/,
);
expect(
  "a button that sends is not a fold",
  await use("expand", { ref: refOf(page, /button/) }),
  /REFUSED: This may do more/,
);

page = await use("open", { address: `${site}/hovers` });
page = await use("hover", { ref: refOf(page, /img/) });
expect("the mouse over a picture", page, /name: user1/);

page = await use("open", {
  address: "https://www.w3.org/WAI/ARIA/apg/patterns/accordion/examples/accordion/",
});
const fold = refOf(page, /button "Billing Address"/);
expect("a fold opens", await use("expand", { ref: fold }), /button "Billing Address" \[expanded\]/);

await use("open", { address: "https://example.com/" });
expect("back", await use("back"), /accordion/);
expect("forward", await use("forward"), /example\.com/);
expect("reload", await use("reload"), /example\.com/);
expect("wait", await use("wait", { seconds: 1 }), /example\.com/);
expect("a part that is not there", await use("more", { part: 2 }), /REFUSED: This page has only 1/);
expect(
  "this computer",
  await use("open", { address: "http://127.0.0.1:8799/" }),
  /REFUSED|ERR_|refus|403/i,
);

await browser.close();
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : "All right");
process.exitCode = failed ? 1 : 0;

import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { log, openApp, say } from "./world.ts";

const CHART =
  '{"title":"Spending","type":"bar","labels":["Aug","Sep"],"series":[{"name":"Euros","values":[320,410]}]}';
const REPLY = `Here it is.

> [!WARNING]
> Pay before Friday.

- [x] Booked

\`\`\`ts
${Array.from({ length: 30 }, (_, i) => `const line${i + 1} = ${i + 1};`).join("\n")}
\`\`\`

| Name | Price |
| --- | --- |
| =1+1 | 24 |
| Évora | 31 |
| C | 5 |
| D | 6 |
| E | 7 |

\`\`\`chart
${CHART}
\`\`\`

\`\`\`chart
{"type":"radar"}
\`\`\`

![The river](https://photos.example.com/river.jpg?secret=1)

<img src="https://photos.example.com/raw.jpg">`;

it("a reply shows code, tables, charts and callouts, and loads nothing from outside", async () => {
  const { page } = await openApp({
    reply: async function* () {
      yield REPLY;
    },
  });
  const outside: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("photos.example.com")) outside.push(request.url());
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await say(page, "Show me");
  const messages = log(page);
  await messages.getByRole("note", { name: "Warning" }).getByText("Pay before Friday.").waitFor();
  await messages.getByRole("img", { name: "Done", exact: true }).waitFor();

  // Copying takes the whole code, also the part that is folded away.
  expect(await messages.getByText("line30").count()).toBe(0);
  await messages.getByRole("button", { name: "Copy code" }).first().click();
  await messages.getByRole("button", { name: "Copied" }).waitFor();
  const read = () =>
    page
      .evaluate(() => navigator.clipboard.readText())
      .then((text) => text.replaceAll("\r\n", "\n"));
  expect(await read()).toContain("const line30 = 30;");
  await messages.getByRole("button", { name: "Show all 30 lines" }).click();
  await messages.getByText("line30").waitFor();

  await messages.getByRole("button", { name: "Copy", exact: true }).click();
  await expect.poll(read).toBe("Name\tPrice\n'=1+1\t24\nÉvora\t31\nC\t5\nD\t6\nE\t7");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    messages.getByRole("button", { name: "Save as CSV" }).click(),
  ]);
  expect(await readFile(await download.path(), "utf8")).toMatch(
    /^\uFEFFName,Price\r\n'=1\+1,24\r\n/,
  );

  await messages.getByRole("img", { name: "Spending" }).waitFor();
  await messages.getByText('{"type":"radar"}').waitFor();

  await messages.getByRole("button", { name: /The river/ }).click();
  const question = page.getByRole("alertdialog");
  await question.getByText("https://photos.example.com/river.jpg?secret=1").waitFor();
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(await messages.locator("img").count()).toBe(0);
  expect(outside).toEqual([]);
});

it("half a table, code or chart looks calm while a reply is written", async () => {
  let go = () => {};
  const next = () => new Promise<void>((resolve) => (go = resolve));
  let waiting = next();
  const step = async () => {
    const now = go;
    waiting = next();
    now();
  };
  const { page } = await openApp({
    reply: async function* () {
      for (const part of [
        "Costs so far.\n\n| Name | Pri",
        "ce |\n| --- | --- |\n| Tram | 3 |\n| Tr",
        `ain | 24 |\n\n\`\`\`chart\n${CHART.slice(0, 40)}`,
        `${CHART.slice(40)}\n\`\`\`\n\nDone.`,
      ]) {
        yield part;
        await waiting;
      }
    },
  });
  await say(page, "Costs?");
  const messages = log(page);
  await messages.getByText("Costs so far.").waitFor();
  expect(await messages.getByText("|").count()).toBe(0);
  await step();
  await messages.getByRole("cell", { name: "Tram" }).waitFor();
  expect(await messages.getByRole("row").count()).toBe(2);
  await step();
  await messages.getByText("Drawing a chart…").waitFor();
  expect(await messages.getByText('"title"').count()).toBe(0);
  await step();
  await messages.getByRole("img", { name: "Spending" }).waitFor();
  await step();
});

it("the owner's own message keeps its words, and an added file opens", async () => {
  const { page } = await openApp({ width: 375, height: 700 });
  await say(
    page,
    "**Two** things:\n- run `pnpm test`\n- see https://example.com/a.\n\ntrip.csv\n```\nTrain,Price\nIC,24\n```",
  );
  const messages = log(page);
  await messages.getByText("**Two** things:").waitFor();
  await messages.getByRole("link", { name: "https://example.com/a", exact: true }).waitFor();
  await messages.getByRole("button", { name: "Open trip.csv" }).click();
  await page.getByRole("dialog").getByRole("cell", { name: "IC" }).waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

/**
 * Uses real windows on Windows: a small one of our own, then the Calculator, which it opens and
 * closes. Run it by hand: `node packages/server/test/apps-live.ts`.
 */
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Apps, askApps } from "../src/apps.ts";
import { isBlocked, nameOf, neverUsed } from "../src/programs.ts";

const say = (what: string, ok: unknown) => console.log(ok ? "ok  " : "FAIL", what);
const refused = async (request: Parameters<typeof askApps>[0]) => (await askApps(request)).refused;

const form = spawn(
  "powershell.exe",
  [
    "-NoProfile",
    "-STA",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    join(import.meta.dirname, "apps-window.ps1"),
  ],
  { stdio: "ignore" },
);
const find = async (title: RegExp) => {
  for (let i = 0; i < 8; i++) {
    const { windows = [] } = await askApps({ action: "windows" });
    const found = windows.find((one) => title.test(one.title));
    if (found) return found;
    await wait(500);
  }
  throw new Error(`No window ${title}`);
};
const mine = await find(/^RightThere test window$/);
const target = { window: mine.id, title: mine.title, allowed: [mine.path] };
const { parts = [] } = await askApps({ action: "read", ...target });
const part = (name: string) => ({
  ...target,
  name,
  ref: parts.find((one) => one.name === name)?.ref,
});
say("a password is not shown", !JSON.stringify(parts).includes("hunter2"));
say("fills a box", (await askApps({ action: "fill", ...part("Note"), text: "héllo “Ω”" })).done);
say("presses a button", (await askApps({ action: "click", ...part("Save") })).done);
const after = await askApps({ action: "read", ...target });
say("the program noticed", JSON.stringify(after).includes("Saved: héllo “Ω”"));
say("refuses a password box", await refused({ action: "fill", ...part("Password"), text: "x" }));
say("refuses a disabled button", await refused({ action: "click", ...part("Delete") }));
say("refuses another name", await refused({ action: "click", ...part("Save"), name: "Send" }));
say("refuses other programs", await refused({ action: "read", ...target, allowed: [] }));
const { bounds: place } = await askApps({ action: "place", ...part("Save") });
say(`says where the button is, in real pixels: ${place}. Compare with a screenshot`, place);
say("also where a disabled one is", (await askApps({ action: "place", ...part("Delete") })).bounds);
form.kill();

if (process.platform === "win32") {
  // A renamed copy of the command prompt still says what it is.
  const folder = mkdtempSync(join(tmpdir(), "rightthere-renamed-"));
  const copy = join(folder, "notes.exe");
  copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), copy);
  const renamed = spawn(copy, ["/k", "title RightThere renamed"], { detached: true });
  const { windows = [] } = await wait(1500).then(() => askApps({ action: "windows" }));
  const shown = windows.find(({ title }) => title.includes("RightThere renamed"));
  if (shown) say("a renamed command prompt is refused", isBlocked(shown));
  else console.log("skip a renamed command prompt: it opened no window. Try it from a terminal.");
  renamed.kill();
  await wait(500);
  rmSync(folder, { recursive: true, force: true });
}

if (process.argv.includes("calculator")) {
  const apps = new Apps();
  const { windows = [] } = await askApps({ action: "windows" });
  if (windows.some(({ title }) => title === "Calculator")) throw new Error("Close it first.");
  spawn("calc.exe", { stdio: "ignore" });
  await wait(2500);
  const calculator = await find(/^Calculator$/);
  say(`${nameOf(calculator.path)} can be offered`, !isBlocked(calculator));
  say(
    "it is known as Calculator, for the list of the owner",
    neverUsed(calculator, [{ name: "Calculator" }]),
  );
  const id = (await apps.call("windows", {})).text.split(" ")[0] ?? "";
  const window = { window: id, title: "Calculator" };
  const read = async () => (await apps.call("read", window)).text;
  const before = await read();
  for (const name of ["Seven", "Multiply by", "Six", "Equals", "Close Calculator"]) {
    if (name.startsWith("Close")) say("7 × 6 = 42", / 42\b/.test(await read()));
    const ref = new RegExp(`^\\s*(\\S+) Button "${name}"`, "m").exec(before)?.[1] ?? "";
    await apps.call("click", { ...window, ref, name });
  }
}

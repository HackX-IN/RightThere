import { spawn } from "node:child_process";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Hands } from "../src/hands.ts";
import { NotStartedError, PartlyError } from "../src/tool-source.ts";

const open: Hands[] = [];
afterEach(() => {
  for (const one of open.splice(0)) one.close();
});

function hands(platform: NodeJS.Platform = "win32", modes: Record<string, string> = {}) {
  const started: string[] = [];
  const made = new Hands((mode) => {
    started.push(mode);
    const file = join(import.meta.dirname, "fake-hands.mjs");
    return spawn(process.execPath, [file, modes[mode] ?? mode], {
      stdio: ["pipe", "pipe", "pipe"],
    });
  }, platform);
  open.push(made);
  const touched = vi.fn();
  const lost = vi.fn();
  return { made, started, touched, lost, watch: () => made.watch(touched, lost) };
}

it("sends nothing to the mouse while nobody watches for the owner", async () => {
  const { made, watch } = hands();
  await expect(made.ask({ action: "type", text: "x" })).rejects.toThrow(/Nobody watches/);
  const end = await watch();
  await expect(made.ask({ action: "type", text: "x" })).resolves.toEqual({ done: true });
  end();
  await expect(made.ask({ action: "type", text: "x" })).rejects.toThrow(/Nobody watches/);
  // A picture takes nothing from the owner's hands.
  await expect(made.ask({ action: "capture" })).resolves.toMatchObject({ size: [1, 1] });
});

it("tells a touch at once, and says that the action had not begun", async () => {
  const { made, watch, touched } = hands();
  await watch();
  await expect(made.ask({ action: "type", text: "touch" })).rejects.toThrow(NotStartedError);
  expect(touched).toHaveBeenCalledExactlyOnceWith("input");
  // The helper lets the bot go on only when it is told again that the hands are off.
  await expect(made.ask({ action: "type", text: "x" })).resolves.toEqual({ done: true });
});

it("is stopped in the middle, and then does not claim that nothing happened", async () => {
  const { made, watch } = hands();
  await watch();
  const stop = new AbortController();
  const run = made.ask({ action: "type", text: "slow" }, stop.signal);
  setTimeout(() => stop.abort(), 50);
  const error = await run.catch((problem: unknown) => problem);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(NotStartedError);
});

it("tells apart what was refused before and after it began", async () => {
  const { made, watch } = hands();
  await watch();
  const refused = made.ask({ action: "type", text: "refuse", what: "“Ω” 😀" });
  await expect(refused).rejects.toThrow(new NotStartedError("No “Ω” 😀."));
  const partly = made.ask({ action: "type", text: "partly" });
  await expect(partly).rejects.toBeInstanceOf(PartlyError);
});

it("reports that the watching is lost when a helper dies", async () => {
  const { made, watch, lost } = hands();
  await watch();
  await expect(made.ask({ action: "type", text: "die" })).rejects.toThrow(/did not say/);
  expect(lost).toHaveBeenCalled();
});

it.each(["dead", "nonsense"])("does not act with a %s helper", async (act) => {
  const { watch } = hands("win32", { act });
  await expect(watch()).rejects.toThrow(/could not be reached/);
});

it("watches with a helper of its own on macOS, and without it nothing starts", async () => {
  const mac = hands("darwin");
  const end = await mac.watch();
  expect(mac.started).toEqual(["act", "watch"]);
  end();
  // Ending the watch on purpose is no loss.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(mac.lost).not.toHaveBeenCalled();
  await expect(hands("darwin", { watch: "dead" }).watch()).rejects.toThrow(/could not be reached/);
});

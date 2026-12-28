import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { Choices } from "../src/choices.ts";

const dir = mkdtempSync(join(tmpdir(), "rightthere-choices-"));
afterAll(() => rmSync(dir, { recursive: true }));

it("keeps the owner's choices, and starts over when the file is damaged", () => {
  const choices = new Choices({
    isPackaged: false,
    getPath: () => dir,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => {
      throw new Error("Only an installed app may start with the computer.");
    },
  });
  choices.save({ zoom: 1.5 });
  choices.save({ background: true, login: true });
  expect(choices.read()).toMatchObject({ background: true, zoom: 1.5, login: false });
  expect(readdirSync(dir)).toEqual(["choices.json"]);
  writeFileSync(join(dir, "choices.json"), '{"background":tr');
  expect(choices.read()).toMatchObject({ background: true, zoom: 1 });
  choices.save({ background: true });
  expect(choices.read().background).toBe(true);
});

it("leaves the start with Windows to Windows when it came from the Store", () => {
  const choices = new Choices(
    {
      isPackaged: true,
      getPath: () => dir,
      getLoginItemSettings: () => ({ openAtLogin: false }),
      setLoginItemSettings: () => expect.unreachable(),
    },
    true,
  );
  choices.save({ login: true });
  expect(choices.read()).toMatchObject({ canLogin: false, store: true });
});

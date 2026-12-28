import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { BotAccount, readAddress } from "../src/meeting-account.ts";

test("knows whose account it is, and removes it with its whole profile", async () => {
  const data = mkdtempSync(join(tmpdir(), "rt-account-"));
  const profile = join(data, "meet-account");
  try {
    const account = new BotAccount(data);
    expect(account.state()).toEqual({
      signingIn: false,
      name: "",
      added: false,
    });
    mkdirSync(profile);
    writeFileSync(join(profile, "signed-in"), "sam.assistant@example.com");
    expect(account.state().name).toBe("sam.assistant@example.com");
    await account.forget();
    // Without its mark the bot counts as signed out, and the settings offer to add it again.
    expect(account.state()).toEqual({ signingIn: false, name: "", added: false });
    await account.remove();
    expect(existsSync(profile)).toBe(false);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

test("reads whose account it is from the labels on Google's page", () => {
  expect(readAddress(["Menu", "Google Account: Sam's AI \n(sam.assistant@gmail.com)"])).toBe(
    "sam.assistant@gmail.com",
  );
  expect(readAddress(["Write @ somebody"])).toBe("");
});

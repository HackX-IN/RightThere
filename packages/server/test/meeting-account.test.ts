import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { BotAccount, readAddress } from "../src/meeting-account.ts";

test("knows each app on its own, forgets one alone, and removes the account as a whole", async () => {
  const data = mkdtempSync(join(tmpdir(), "rt-account-"));
  const profile = join(data, "meet-account");
  try {
    const account = new BotAccount(data);
    expect(account.state()).toEqual({
      signingIn: false,
      name: "",
      added: false,
      stuck: [],
    });
    mkdirSync(profile);
    writeFileSync(join(profile, "signed-in"), "sam.assistant@example.com");
    writeFileSync(join(profile, "signed-in-clickup"), "");
    expect(account.state().name).toBe("sam.assistant@example.com");
    await account.forget("clickup");
    expect(account.signedIn("clickup")).toBe(false);
    // With Google there, a bot may try ClickUp, until ClickUp has once refused.
    expect(account.canJoin("clickup")).toBe(true);
    writeFileSync(join(profile, "needs-owner-clickup"), "");
    expect(account.canJoin("clickup")).toBe(false);
    expect(account.canJoin("meet")).toBe(true);
    expect(account.state().stuck).toEqual(["clickup"]);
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

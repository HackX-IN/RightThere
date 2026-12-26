import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { meetingAccounts } from "../src/meeting-account.ts";

test("keeps the two sign-ins apart in one profile, and the last one out removes it", async () => {
  const data = mkdtempSync(join(tmpdir(), "rt-account-"));
  const profile = join(data, "meet-account");
  try {
    const { meet, clickup } = meetingAccounts(data);
    mkdirSync(profile);
    writeFileSync(join(profile, "signed-in"), "");
    expect(meet.state().signedIn).toBe(true);
    expect(clickup.state().signedIn).toBe(false);
    await meet.signOut();
    expect(existsSync(profile)).toBe(false);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

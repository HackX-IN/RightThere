import { expect, test } from "vitest";
import { readMeetingLink } from "../src/meeting-link.ts";

test("takes a Meet link and the link of a SyncUp, without what follows the address", () => {
  expect(readMeetingLink(" https://meet.google.com/abc-defg-hij?authuser=1 ")).toEqual({
    site: "meet",
    url: "https://meet.google.com/abc-defg-hij",
  });
  const syncup = "https://app.clickup.com/123/chat/r/14abc-76/syncup";
  expect(readMeetingLink(`${syncup}?x=1#y`)).toEqual({ site: "clickup", url: syncup });
});

test("refuses other sites, other ClickUp pages and addresses that only look right", () => {
  for (const link of [
    "http://app.clickup.com/123/chat/r/14abc-76/syncup",
    "https://app.clickup.com/123/chat/r/14abc-76",
    "https://app.clickup.com.example.com/123/chat/r/14abc-76/syncup",
    "https://user@app.clickup.com/123/chat/r/14abc-76/syncup",
    "https://app.clickup.com:8443/123/chat/r/14abc-76/syncup",
    "https://us05web.zoom.us/j/123",
  ]) {
    expect(readMeetingLink(link), link).toHaveProperty("problem");
  }
});

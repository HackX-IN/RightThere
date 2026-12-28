import { expect, test } from "vitest";
import { readMeetingLink } from "../src/meeting-link.ts";

test("takes a Meet link, without what follows the address", () => {
  expect(readMeetingLink(" https://meet.google.com/abc-defg-hij?authuser=1 ")).toEqual({
    url: "https://meet.google.com/abc-defg-hij",
  });
});

test("refuses other sites and addresses that only look right", () => {
  for (const link of [
    "http://meet.google.com/abc-defg-hij",
    "https://meet.google.com/landing",
    "https://meet.google.com.example.com/abc-defg-hij",
    "https://user@meet.google.com/abc-defg-hij",
    "https://meet.google.com:8443/abc-defg-hij",
    "https://app.clickup.com/123/chat/r/14abc-76/syncup",
    "https://us05web.zoom.us/j/123",
  ]) {
    expect(readMeetingLink(link), link).toHaveProperty("problem");
  }
});

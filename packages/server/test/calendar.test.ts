import { expect, it } from "vitest";
import { readEvents } from "../src/calendar.ts";

const now = Date.parse("2026-12-25T10:00:00Z");
const at = (time: string) => ({ dateTime: `2026-12-25T${time}:00Z` });
const read = (events: unknown[]) => readEvents(JSON.stringify({ events }), now);

it("finds the meeting link wherever an invitation has it, in the order of time", () => {
  const found = read([
    {
      id: "2",
      summary: "Review",
      start: at("15:00"),
      end: at("16:00"),
      description:
        'Join: <a href="https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?a=1&amp;b=2">here</a>',
    },
    {
      id: "1",
      summary: "Stand-up",
      start: at("11:00"),
      end: at("11:15"),
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
    },
  ]);
  expect(found?.map(({ title }) => title)).toEqual(["Stand-up", "Review"]);
  expect(found?.[0]?.url).toBe("https://meet.google.com/abc-defg-hij");
  expect(found?.[1]?.url).toMatch(/^https:\/\/teams\.microsoft\.com\/l\/meetup-join\//);
});

it("leaves out what no bot can join", () => {
  const link = { conferenceUrl: "https://meet.google.com/abc-defg-hij" };
  expect(
    read([
      { id: "over", ...link, start: at("08:00"), end: at("09:00") },
      { id: "whole day", ...link, start: { date: "2026-12-26" } },
      { id: "cancelled", ...link, status: "cancelled", start: at("11:00") },
      { id: "no link", start: at("11:00"), location: "Room 4" },
      { id: "elsewhere", start: at("11:00"), location: "https://evil.example/abc-defg-hij" },
    ]),
  ).toEqual([]);
  expect(readEvents("Sorry", now)).toBeUndefined();
  expect(readEvents("{}", now)).toEqual([]);
});

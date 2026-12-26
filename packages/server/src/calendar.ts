import { z } from "zod";
import { APPS, appOf } from "./app-catalog.ts";
import { readMeetingLink } from "./meeting-link.ts";
import type { Toolbox } from "./toolbox.ts";

const CALENDAR = APPS.find(({ id }) => id === "calendar");
const MAX_EVENTS = 50;

const moment = z.object({ dateTime: z.string().optional() }).loose().optional();
const answer = z.object({
  events: z
    .array(
      z
        .object({
          id: z.string(),
          summary: z.string().default("Meeting"),
          status: z.string().optional(),
          conferenceUrl: z.string().optional(),
          location: z.string().optional(),
          description: z.string().optional(),
          start: moment,
          end: moment,
        })
        .loose(),
    )
    .default([]),
});

export interface CalendarMeeting {
  id: string;
  title: string;
  startsAt: number;
  endsAt: number | null;
  /** Checked: a meeting link that a bot can use. */
  url: string;
}

export type Upcoming =
  | { state: "not_connected" }
  | { state: "ok"; meetings: CalendarMeeting[] }
  | { state: "problem"; problem: string };

/** The link may stand in its own field, or in the text of an invitation. */
function linkOf(texts: (string | undefined)[]): string | undefined {
  for (const text of texts) {
    for (const [found] of (text ?? "").matchAll(/https:\/\/[^\s<>"')\]]+/g)) {
      const link = readMeetingLink(found.replaceAll("&amp;", "&"));
      if ("url" in link) return link.url;
    }
  }
  return undefined;
}

export function readEvents(text: string, now = Date.now()): CalendarMeeting[] | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = answer.safeParse(value);
  if (!parsed.success) return undefined;
  return parsed.data.events
    .flatMap((event) => {
      const url = linkOf([event.conferenceUrl, event.location, event.description]);
      const startsAt = Date.parse(event.start?.dateTime ?? "");
      const endsAt = Date.parse(event.end?.dateTime ?? "");
      const over = (Number.isNaN(endsAt) ? startsAt : endsAt) < now;
      // An event for whole days has no time at which a bot could join.
      if (!url || Number.isNaN(startsAt) || over || event.status === "cancelled") return [];
      return [
        {
          id: event.id,
          title: event.summary.trim().slice(0, 120) || "Meeting",
          startsAt,
          endsAt: Number.isNaN(endsAt) ? null : endsAt,
          url,
        },
      ];
    })
    .sort((a, b) => a.startsAt - b.startsAt);
}

/** The owner's meetings of the next seven days, read when they open the page. Nothing is kept. */
export async function upcomingMeetings(toolbox: Toolbox, signal?: AbortSignal): Promise<Upcoming> {
  const sources = toolbox
    .sources()
    .filter((row) => CALENDAR !== undefined && appOf(row)?.id === CALENDAR.id);
  if (sources.length === 0) return { state: "not_connected" };
  const input = { pageSize: MAX_EVENTS, orderBy: "startTime" };
  const found = new Map<string, CalendarMeeting>();
  let problem: Upcoming | undefined;
  let answered = false;
  for (const source of sources) {
    const { status, result } = await toolbox.readForOwner(source.id, "list_events", input, signal);
    if (status !== "done") {
      problem ??= { state: "problem", problem: result.slice(0, 300) };
      continue;
    }
    const meetings = readEvents(result);
    if (!meetings) {
      problem ??= {
        state: "problem",
        problem: "Google Calendar answered in a way RightThere cannot read.",
      };
      continue;
    }
    answered = true;
    // One meeting that two accounts were both invited to is listed once.
    for (const meeting of meetings) found.set(`${meeting.url} ${meeting.startsAt}`, meeting);
  }
  // One account that cannot be read does not hide the meetings of the others.
  if (!answered && problem) return problem;
  return { state: "ok", meetings: [...found.values()].sort((a, b) => a.startsAt - b.startsAt) };
}

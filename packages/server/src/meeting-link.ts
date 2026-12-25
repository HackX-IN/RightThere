const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const TEAMS_HOSTS = ["teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft"];
const TEAMS_PATH = /^\/(meet\/\d{6,20}|l\/meetup-join\/[^/]{10,300}\/\d+)$/;
/** What a Teams link needs besides its path: the passcode, or who made the meeting. */
const TEAMS_KEEPS = ["p", "context"];

export type MeetingSite = "meet" | "teams";

/** The site and the cleaned address of a link that a guest can use, or what is wrong with it. */
export function readMeetingLink(
  text: string,
): { site: MeetingSite; url: string } | { problem: string } {
  const url = URL.parse(text.trim());
  const plain = url?.protocol === "https:" && !url.username && !url.password && !url.port;
  if (url && plain) {
    const bare = `${url.origin}${url.pathname}`;
    if (MEET.test(bare)) return { site: "meet", url: bare };
    if (TEAMS_HOSTS.includes(url.hostname) && TEAMS_PATH.test(url.pathname)) {
      const kept = new URLSearchParams();
      for (const name of TEAMS_KEEPS) {
        const value = url.searchParams.get(name);
        if (value) kept.set(name, value);
      }
      return { site: "teams", url: kept.size > 0 ? `${bare}?${kept}` : bare };
    }
    if (/(^|\.)zoom\.(us|com)$/.test(url.hostname)) {
      return {
        problem:
          "Zoom turns automated guests away. Join it yourself and let the bot listen on your computer.",
      };
    }
  }
  return { problem: "Use a Google Meet or Microsoft Teams link." };
}

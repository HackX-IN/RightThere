const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
/** What "Copy Link" gives inside a SyncUp: the workspace, then the channel. */
const SYNCUP = /^https:\/\/app\.clickup\.com\/\d+\/chat\/r\/[\w-]+\/syncup$/;

/** Only what has been tried in a real call is offered (decision 47). */
export type MeetingSite = "meet" | "clickup";

/** The site and the cleaned address of a link that a bot can use, or what is wrong with it. */
export function readMeetingLink(
  text: string,
): { site: MeetingSite; url: string } | { problem: string } {
  const url = URL.parse(text.trim());
  const plain = url?.protocol === "https:" && !url.username && !url.password && !url.port;
  if (url && plain) {
    const bare = `${url.origin}${url.pathname}`;
    if (MEET.test(bare)) return { site: "meet", url: bare };
    if (SYNCUP.test(bare)) return { site: "clickup", url: bare };
  }
  return {
    problem:
      "A bot can join Google Meet and ClickUp SyncUps only. Use a meet.google.com link, or a SyncUp's link from Copy Link inside the call.",
  };
}

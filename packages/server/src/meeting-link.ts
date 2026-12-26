const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

/** Only what has been tried in a real call is offered (decision 47). */
export type MeetingSite = "meet";

/** The site and the cleaned address of a link that a bot can use, or what is wrong with it. */
export function readMeetingLink(
  text: string,
): { site: MeetingSite; url: string } | { problem: string } {
  const url = URL.parse(text.trim());
  const plain = url?.protocol === "https:" && !url.username && !url.password && !url.port;
  if (url && plain) {
    const bare = `${url.origin}${url.pathname}`;
    if (MEET.test(bare)) return { site: "meet", url: bare };
  }
  return { problem: "A bot can join Google Meet only. Use a meet.google.com link." };
}

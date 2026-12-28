const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
/**
 * The cleaned address of a link that a bot can use, or what is wrong with it. Only what is proven in
 * real calls is offered (decision 47), which is Google Meet.
 */
export function readMeetingLink(text: string): { url: string } | { problem: string } {
  const url = URL.parse(text.trim());
  const plain = url?.protocol === "https:" && !url.username && !url.password && !url.port;
  if (url && plain) {
    const bare = `${url.origin}${url.pathname}`;
    if (MEET.test(bare)) return { url: bare };
  }
  return {
    problem: "A bot can join Google Meet only. Use a meet.google.com link.",
  };
}

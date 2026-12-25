export interface PastedLink {
  text: string;
  address: string;
}

/** The web links in copied rich text. The document made here never runs or loads anything. */
export function linksIn(html: string): PastedLink[] {
  const page = new DOMParser().parseFromString(html, "text/html");
  return [...page.querySelectorAll("a[href]")].flatMap((link) => {
    const address = link.getAttribute("href")?.trim() ?? "";
    const text = link.textContent?.trim() ?? "";
    const isWeb = URL.canParse(address) && /^https?:$/.test(new URL(address).protocol);
    return isWeb && text ? [{ text, address }] : [];
  });
}

/** Writes each address behind its words, because a plain copy of a page leaves them out. */
export function withAddresses(plain: string, links: PastedLink[]): string {
  let done = "";
  let rest = plain;
  for (const { text, address } of links) {
    const words = text.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const found = new RegExp(words.join("\\s+")).exec(rest);
    if (!found) continue;
    const end = found.index + found[0].length;
    done += rest.slice(0, end);
    rest = rest.slice(end);
    if (!plain.includes(address.replace(/\/$/, ""))) done += ` (${address})`;
  }
  return done + rest;
}

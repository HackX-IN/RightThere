const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/**
 * The origin of a RightThere server, from an address the owner typed. Anyone on the way could read
 * the access key over plain HTTP, so only this computer may use it.
 */
export function serverOrigin(address: string): string | null {
  const typed = address.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  if (!url || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    return null;
  }
  const safe =
    url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.includes(url.hostname));
  return safe ? url.origin : null;
}

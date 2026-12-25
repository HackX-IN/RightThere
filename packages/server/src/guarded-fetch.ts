import { lookup as resolveName } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch as rawFetch } from "undici";

const MAX_REDIRECTS = 5;
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;

/** Every range that is not the public internet: https://www.iana.org/assignments/iana-ipv4-special-registry */
const closedV4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  closedV4.addSubnet(address, prefix, "ipv4");
}
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
/** Special uses inside the public range, among them tunnels that carry an IPv4 address. */
const closedV6 = new BlockList();
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  closedV6.addSubnet(address, prefix, "ipv6");
}

export class BlockedAddressError extends Error {
  override name = "BlockedAddressError";
  constructor() {
    super("This address is not on the public internet.");
  }
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !closedV4.check(address, "ipv4");
  if (family === 6) return publicV6.check(address, "ipv6") && !closedV6.check(address, "ipv6");
  return false;
}

/** Where cloud servers hand out their own keys, also written as IPv6. Nobody has a tool there. */
const METADATA = /^(169\.254\.|::ffff:a9fe:|fe80:|fd00:ec2:)/;

/** True for an address that is plainly this computer or the owner's own network. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return !isPublicAddress(host) && !METADATA.test(host);
  return host === "localhost" || host.endsWith(".local");
}

/** The connection uses exactly the addresses that were checked, so a second lookup cannot differ. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  resolveName(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, "");
    const [first] = found;
    if (!first || !found.every(({ address }) => isPublicAddress(address))) {
      return callback(new BlockedAddressError(), "");
    }
    if (options.all) callback(null, found);
    else callback(null, first.address, first.family);
  });
};

const publicOnly = new Agent({ connect: { lookup: publicLookup } });
const anywhere = new Agent();

export interface GuardedFetchOptions {
  /** One origin the owner chose, which may be on their own network. Never a bot's choice. */
  trustedOrigin?: string;
  maxBytes?: number;
  /** For the whole answer. 0 leaves it to the caller's own signal, for streams that stay open. */
  timeoutMs?: number;
}

/**
 * The only way to an address that a person, a bot or a tool supplied. Each step of a redirect is
 * checked again, and secrets in headers do not follow it to another site.
 */
export function guardedFetch(options: GuardedFetchOptions = {}) {
  const { trustedOrigin, maxBytes = DEFAULT_MAX_BYTES, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  return async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const signals = [init.signal, timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined];
    const signal = AbortSignal.any(signals.filter((one) => one != null));
    let url = new URL(input);
    let request = { ...init };
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const trusted = url.origin === trustedOrigin;
      checkUrl(url, trusted);
      const response = (await rawFetch(url, {
        ...(request as object),
        redirect: "manual",
        signal,
        dispatcher: trusted ? anywhere : publicOnly,
      })) as unknown as Response;
      const location = response.headers.get("location");
      if (response.status < 300 || response.status > 399 || !location) {
        return limited(response, maxBytes);
      }
      await response.body?.cancel();
      const next = new URL(location, url);
      const method = (request.method ?? "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        // Sending the same change to a second address is not what was asked for.
        throw new Error("The server sent this request somewhere else.");
      }
      if (next.origin !== url.origin) request = { method, signal };
      url = next;
    }
    throw new Error("Too many redirects.");
  };
}

function checkUrl(url: URL, trusted: boolean): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new BlockedAddressError();
  if (url.username || url.password) throw new BlockedAddressError();
  if (trusted) return;
  // An address written as numbers is never looked up, so the check above would not see it.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new BlockedAddressError();
}

function limited(response: Response, maxBytes: number): Response {
  if (!response.body) return response;
  let size = 0;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maxBytes) controller.error(new Error("The answer is too large."));
        else controller.enqueue(chunk);
      },
    }),
  );
  const { status, statusText } = response;
  const copy = new Response(body, { status, statusText, headers: [...response.headers] });
  Object.defineProperty(copy, "url", { value: response.url });
  return copy;
}

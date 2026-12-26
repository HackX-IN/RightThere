/** The one Composio tool that the app itself calls, when the owner presses Connect on an app. */
export const COMPOSIO_CONNECT = "COMPOSIO_MANAGE_CONNECTIONS";

export type ComposioAnswer =
  { state: "connected" } | { state: "sign_in"; url: string } | { state: "unknown" };

/**
 * Reads Composio's answer. Its exact shape is not published, so only two things are taken from it:
 * a link to allow access, and whether a connection is active. A link is opened only when it is
 * Composio's own, because the text comes from outside.
 */
export function readComposioAnswer(text: string): ComposioAnswer {
  for (const [found] of text.matchAll(/https:\/\/[^\s"'<>)\]\\]+/g)) {
    const url = URL.parse(found);
    const host = url?.hostname ?? "";
    if (url && !url.username && (host === "composio.dev" || host.endsWith(".composio.dev"))) {
      return { state: "sign_in", url: url.href };
    }
  }
  const active =
    /"(status|connection_status)"\s*:\s*"active"|"has_active_connection"\s*:\s*true|"active_connections"\s*:\s*[1-9]/i;
  return active.test(text) ? { state: "connected" } : { state: "unknown" };
}

import { serverOrigin } from "@rightthere/server/server-origin";
import { z } from "zod";

/** What is kept on disk while the app uses the owner's own server. The key is encrypted. */
export const savedRemote = z.object({
  origin: z.string().refine((origin) => serverOrigin(origin) === origin),
  key: z.base64(),
});

export const accessKey = z.string().trim().min(32).max(200);
export const remoteInput = z.object({
  address: z
    .string()
    .max(300)
    .transform((address, context) => {
      const origin = serverOrigin(address);
      if (origin) return origin;
      context.addIssue({ code: "custom", message: "Not a safe server address." });
      return z.NEVER;
    }),
  key: accessKey,
});

export interface Current {
  kind: "local" | "remote";
  origin: string;
  key: string;
}

export interface Sender {
  isMainFrame: boolean;
  origin: string;
}

/** Only the app's own page may ask for anything, never a frame in it or a page that replaced it. */
export function isTrusted(sender: Sender, current: Current | undefined): current is Current {
  return current !== undefined && sender.isMainFrame && sender.origin === current.origin;
}

/** Links leave for the browser. Other schemes can start programs. */
export function opensInBrowser(link: string): boolean {
  const url = URL.parse(link);
  return url !== null && ["https:", "http:"].includes(url.protocol);
}

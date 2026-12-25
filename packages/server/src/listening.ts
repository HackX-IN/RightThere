import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { type WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { JoinMeeting } from "./meet.ts";
import { type Allowed, isOwnPage, keepAlive, refuse, toFloats } from "./socket.ts";
import { NotStartedError } from "./tool-source.ts";

export const LISTEN_PATH = "/listen";
const START_MS = 60_000;
const HELLO_MS = 10_000;

const hello = z.strictObject({ ticket: z.string().max(100) });
/** The first number of every piece of sound says where it came from. */
const SPEAKERS = ["You", "Others"] as const;

interface Expected {
  ticket: string;
  opened: (client: WebSocket) => void;
}

/**
 * Hears a meeting that the owner joined themselves, in any app. The owner's own page sends the
 * microphone and the sound of the computer; the bot is not in the meeting.
 */
export class Listening {
  readonly #sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  #expected: Expected | undefined;

  /** Waits for the page that shows this ticket. The access key itself never goes over the socket. */
  begin(): { ticket: string; join: JoinMeeting } {
    const ticket = randomBytes(32).toString("base64url");
    return {
      ticket,
      join: async ({ onHeard, signal }) => {
        const client = await this.#wait(ticket, signal);
        client.on("message", (data, isBinary) => {
          if (!isBinary) return;
          const bytes = data as Buffer;
          const from = bytes.length > 2 ? SPEAKERS[bytes.readInt16LE(0)] : undefined;
          if (from) onHeard(toFloats(bytes.subarray(2)), from);
        });
        const leave = () => client.close(1000);
        signal.addEventListener("abort", leave, { once: true });
        if (signal.aborted) leave();
        client.send(JSON.stringify({ type: "ready" }));
        return {
          noticeSent: false,
          isOpen: async () => client.readyState === client.OPEN,
          speak: async () => {},
          leave: async () => leave(),
        };
      },
    };
  }

  #wait(ticket: string, signal: AbortSignal): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", fail);
        if (this.#expected?.ticket === ticket) this.#expected = undefined;
      };
      const fail = () => {
        done();
        reject(new NotStartedError("RightThere did not get the sound of this computer."));
      };
      const timer = setTimeout(fail, START_MS);
      signal.addEventListener("abort", fail, { once: true });
      this.#expected = {
        ticket,
        opened: (client) => {
          done();
          resolve(client);
        },
      };
      if (signal.aborted) fail();
    });
  }

  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, allowed: Allowed): void {
    if (!isOwnPage(request, LISTEN_PATH, allowed)) {
      refuse(socket);
      return;
    }
    this.#sockets.handleUpgrade(request, socket, head, (client) => {
      const timer = setTimeout(() => client.close(4401), HELLO_MS);
      client.on("error", () => client.terminate());
      client.once("close", () => clearTimeout(timer));
      keepAlive(client);
      client.once("message", (data, isBinary) => {
        clearTimeout(timer);
        const expected = this.#expected;
        if (isBinary || !expected || !isSame(ticketIn(String(data)), expected.ticket)) {
          return client.close(4401);
        }
        expected.opened(client);
      });
    });
  }

  close(): void {
    for (const client of this.#sockets.clients) client.terminate();
    this.#sockets.close();
  }
}

function isSame(given: string | undefined, ticket: string): boolean {
  const [a, b] = [Buffer.from(given ?? ""), Buffer.from(ticket)];
  return a.length === b.length && timingSafeEqual(a, b);
}

function ticketIn(text: string): string | undefined {
  try {
    return hello.parse(JSON.parse(text)).ticket;
  } catch {
    return undefined;
  }
}

import type { IncomingMessage, Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { serve } from "@hono/node-server";
import { createApp } from "../src/app.ts";
import { type start, TOKEN } from "./helpers.ts";

export type World = ReturnType<typeof start>;

/** Puts a test world on a real port, the way main.ts does it. Port 0 picks a free one. */
export async function listen(world: World, webDir: string, port = 0) {
  let app: ReturnType<typeof createApp> | undefined;
  const server = await new Promise<Server>((resolve, reject) => {
    const starting = serve(
      {
        fetch: (request) => app?.fetch(request) ?? new Response(null, { status: 503 }),
        port,
        hostname: "127.0.0.1",
      },
      () => resolve(starting as Server),
    );
    starting.once("error", reject);
  });
  const { port: chosen } = server.address() as AddressInfo;
  const hosts = [`127.0.0.1:${chosen}`];
  const origins = [`http://${hosts[0]}`];
  app = createApp({
    services: { ...world.services, origins },
    token: TOKEN,
    hosts,
    origins,
    webDir,
    report: (line) => world.reports.push(line),
  });
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) =>
    world.calls.upgrade(request, socket, head, { hosts, origins }),
  );
  return {
    url: `http://${hosts[0]}`,
    port: chosen,
    async close() {
      world.schedules.stop();
      world.telegram.close();
      world.calls.close();
      await world.meetings.close();
      await world.chat.close();
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closed;
      world.db.$client.close();
    },
  };
}

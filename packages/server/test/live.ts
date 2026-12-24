// Runs the real server with the real Claude Code on the owner's plan. Start it by hand: it uses a
// little of the plan. It checks a handover between bots, saved memory and a crash in mid-reply.
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import type { router } from "../src/router.ts";

const PORT = "8799";
const folder = await mkdtemp(join(tmpdir(), "rightthere-live-"));
const keyFile = join(folder, "vault-key");
await writeFile(keyFile, randomBytes(32).toString("base64"));

async function startServer(): Promise<ChildProcess> {
  const child = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts")], {
    env: {
      ...process.env,
      RIGHTTHERE_DATA_DIR: folder,
      RIGHTTHERE_VAULT_KEY_FILE: keyFile,
      RIGHTTHERE_PORT: PORT,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(child.stdout as NodeJS.ReadableStream, "data");
  return child;
}

let server = await startServer();
try {
  const token = await readFile(join(folder, "access-token"), "utf8");
  const api: RouterClient<typeof router> = createORPCClient(
    new RPCLink({
      url: `http://127.0.0.1:${PORT}/rpc`,
      headers: { authorization: `Bearer ${token}` },
    }),
  );
  const settled = async (threadId: string) => {
    for (let i = 0; i < 160; i++) {
      const { messages } = await api.messages.list({ threadId });
      if (messages.every(({ status }) => status !== "queued" && status !== "running")) {
        return messages;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Too slow.");
  };
  const addBot = async (name: string, role: string) =>
    (await api.bots.create({ name, role, engine: "claude", model: "haiku" })).id;
  const print = (messages: Awaited<ReturnType<typeof settled>>) => {
    for (const { authorName, status, text, error } of messages) {
      console.log(
        `  ${authorName} [${error ?? status}]: ${text.replace(/\s+/g, " ").slice(0, 160)}`,
      );
    }
  };

  const cook = await addBot("Remy", "You plan meals.");
  const buyer = await addBot("Kit", "You write shopping lists.");
  const solo = await api.threads.create({ title: "Taste", botIds: [cook] });
  const group = await api.threads.create({ title: "Dinner", botIds: [cook, buyer] });
  await Promise.all([
    api.messages.send({
      threadId: solo.id,
      text: "Please remember that I never eat onions. Then make a two-row table artifact of quick dinners.",
    }),
    api.messages.send({
      threadId: group.id,
      text: "@Remy pick one simple dinner in one sentence, then hand over to Kit for a short list.",
    }),
  ]);
  const [taste, dinner] = await Promise.all([settled(solo.id), settled(group.id)]);
  print(taste);
  print(dinner);
  console.log(
    "memory:",
    (await api.memories.list({ botId: cook })).map(({ text }) => text),
  );
  const made = await api.artifacts.list({ threadId: solo.id });
  console.log(
    "artifacts:",
    made.map(({ kind, title }) => `${kind} ${title}`),
  );

  await api.messages.send({ threadId: solo.id, text: "Name three fruits." });
  await new Promise((resolve) => setTimeout(resolve, 700));
  server.kill("SIGKILL");
  await once(server, "close");
  server = await startServer();
  console.log("after a crash and restart:");
  print((await settled(solo.id)).slice(-2));
} finally {
  server.kill("SIGKILL");
  if (server.exitCode === null && server.signalCode === null) await once(server, "close");
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}

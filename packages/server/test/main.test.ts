import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import { afterEach, expect, it } from "vitest";
import type { router } from "../src/router.ts";

const running = new Set<ChildProcess>();
let dataDir = "";
let port = 0;

afterEach(async () => {
  await Promise.all([...running].map(stop));
  await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A real server process, with data, a key and a port of its own. */
async function prepare() {
  dataDir = await mkdtemp(join(tmpdir(), "rightthere-main-"));
  await writeFile(join(dataDir, "vault-key"), randomBytes(32).toString("base64"));
  port = await new Promise<number>((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
}

function run(env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [join(import.meta.dirname, "../src/main.ts")], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      RIGHTTHERE_DATA_DIR: dataDir,
      RIGHTTHERE_PORT: String(port),
      RIGHTTHERE_VAULT_KEY_FILE: join(dataDir, "vault-key"),
      ...env,
    },
  });
  running.add(child);
  let output = "";
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const ready = new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk;
      if (output.includes("RightThere is running")) resolve();
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("exit", () => reject(new Error(output)));
  });
  ready.catch(() => {});
  return { child, exited, ready, output: () => output };
}

async function stop(child: ChildProcess) {
  running.delete(child);
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  await gone;
}

const client = (token: string): RouterClient<typeof router> =>
  createORPCClient(
    new RPCLink({
      url: `http://127.0.0.1:${port}/rpc`,
      headers: { authorization: `Bearer ${token}` },
    }),
  );

it("keeps the owner's data and access key when it is stopped and started", async () => {
  await prepare();
  const first = run();
  await first.ready;
  const token = await readFile(join(dataDir, "access-token"), "utf8");
  expect(token.length).toBeGreaterThanOrEqual(32);
  expect(first.output()).not.toContain(token);
  await expect(client("wrong").bots.list()).rejects.toMatchObject({ status: 401 });
  await client(token).bots.create({ name: "Kit", engine: "claude", model: "sonnet" });
  await client(token).secrets.set({ name: "note", value: "a-very-secret-value" });

  // Windows gives a process no time to finish, so this is also what a crash leaves behind.
  await stop(first.child);
  const second = run();
  await second.ready;
  expect(await readFile(join(dataDir, "access-token"), "utf8")).toBe(token);
  expect((await client(token).bots.list()).map(({ name }) => name)).toEqual(["Kit"]);
  expect(first.output() + second.output()).not.toContain("a-very-secret-value");
}, 60_000);

it("says that the port is taken, and leaves the first server alone", async () => {
  await prepare();
  const first = run();
  await first.ready;
  const second = run();
  // The desktop app tells the owner what to do when it sees this number.
  expect(await second.exited).toBe(98);
  const token = await readFile(join(dataDir, "access-token"), "utf8");
  expect(await client(token).bots.list()).toEqual([]);
}, 60_000);

it("does not start with settings that are not safe", async () => {
  await prepare();
  for (const env of [
    { RIGHTTHERE_PORT: "99999" },
    { RIGHTTHERE_PUBLIC_URL: "http://example.com" },
  ]) {
    expect(await run(env).exited).not.toBe(0);
  }
  await writeFile(join(dataDir, "vault-key"), "too short");
  const { exited, output } = run();
  expect(await exited).not.toBe(0);
  expect(output()).toContain("vault key is not 32 bytes");
}, 60_000);

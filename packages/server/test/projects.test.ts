import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mapProject } from "../src/project-map.ts";
import { projectTools } from "../src/projects.ts";
import { start } from "./helpers.ts";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function project() {
  const folder = mkdtempSync(join(tmpdir(), "project-"));
  folders.push(folder);
  const write = (path: string, text: string) => {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", folder, ...args], {
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "A",
        GIT_AUTHOR_EMAIL: "a@example.com",
        GIT_COMMITTER_NAME: "A",
        GIT_COMMITTER_EMAIL: "a@example.com",
      },
    });
  const commit = (subject: string) => {
    git("add", "-A");
    git("-c", "commit.gpgsign=false", "commit", "-qm", subject);
  };
  write("README.md", "# Shop\nSells tea.\n");
  write("packages/api/package.json", JSON.stringify({ name: "@shop/api" }));
  write(
    "packages/web/package.json",
    JSON.stringify({ name: "@shop/web", dependencies: { "@shop/api": "*" } }),
  );
  write("packages/web/cart.ts", "export const secretInside = 1;\n");
  write(".env", "TOKEN=do-not-read\n");
  write(".gitignore", ".env\n");
  git("init", "-q");
  commit("Add the cart, asked by ana@example.com");
  return { folder, write, commit, git };
}

describe("a project's map", () => {
  it("shows its parts, which uses which and recent work, but not what is in the files", async () => {
    const { folder } = project();
    const map = await mapProject(folder, AbortSignal.timeout(10_000));
    expect(map).toContain("Sells tea.");
    expect(map).toMatch(/p\d\["packages\/web \(2 files, in 1 recent commits\)"\]/);
    expect(map).toMatch(/p\d --> p\d/);
    expect(map).toContain("Add the cart, asked by [address]");
    expect(map).not.toContain("secretInside");
    expect(map).not.toContain("do-not-read");
  });

  it("runs no program that the repository names, and follows no link out of the folder", async () => {
    const { folder, git } = project();
    const ran = join(folder, "ran");
    git("config", "core.fsmonitor", `touch '${ran}'`);
    git("config", "log.showSignature", "true");
    rmSync(join(folder, "README.md"));
    const outsideFile = join(mkdtempSync(join(tmpdir(), "other-")), "key");
    folders.push(join(outsideFile, ".."));
    writeFileSync(outsideFile, "private words");
    try {
      symlinkSync(outsideFile, join(folder, "README.md"));
    } catch {
      // Windows makes file links only in Developer Mode. A junction to the folder needs no right.
      symlinkSync(join(outsideFile, ".."), join(folder, "README.md"), "junction");
    }
    const map = await mapProject(folder, AbortSignal.timeout(10_000));
    expect(map).not.toContain("private words");
    expect(() => execFileSync("test", ["-e", ran])).toThrow();
  });
});

describe("projects", () => {
  const reply = async function* () {
    yield "Fine.";
  };

  it("tells only the chosen bot, and reads again after a new commit", async () => {
    const { folder, write, commit } = project();
    const world = start(reply);
    const botId = await world.addBot("Mira");
    const otherId = await world.addBot("Sam");
    await world.api.projects.add({ name: "Shop", path: folder, botIds: [botId] });
    const ask = async (bot: string) => {
      const threadId = world.chat.directThread(bot);
      world.chat.send(threadId, "What is new?");
      await world.settled(threadId);
      return world.engine.requests.at(-1)?.system ?? "";
    };
    expect(await ask(botId)).toContain("Add the cart");
    expect(await ask(otherId)).not.toContain("Add the cart");

    write("packages/api/tea.ts", "export {};\n");
    commit("Add green tea");
    const later = Date.now() + 61_000;
    const now = Date.now;
    Date.now = () => later;
    try {
      expect(await ask(botId)).toContain("Add green tea");
    } finally {
      Date.now = now;
    }
  });

  it("refuses a folder that holds everything", async () => {
    const world = start(reply);
    const botIds = [await world.addBot("Mira")];
    for (const path of [homedir(), "relative/folder", join(tmpdir(), "no-such-folder-here")]) {
      await expect(world.api.projects.add({ name: "X", path, botIds })).rejects.toThrow();
    }
  });

  it("can be given from a chat, to one bot and then to another", async () => {
    const { folder } = project();
    const world = start(reply);
    const tools = projectTools(() => world.projects);
    const first = await world.addBot("Mira");
    const second = await world.addBot("Sam");
    expect((await tools.list()).find(({ name }) => name === "add")?.changes).toBe(true);
    const given = await tools.call("add", { path: folder, name: "Shop" }, undefined, first);
    expect(given.text).toContain("Add the cart");
    await tools.call("add", { path: folder }, undefined, second);
    expect(await world.api.projects.list()).toMatchObject([
      { name: "Shop", botIds: [first, second] },
    ]);
    await expect(tools.call("add", { path: "~" }, undefined, first)).rejects.toThrow(
      "folder of one project",
    );
  });
});

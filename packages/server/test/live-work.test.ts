import { expect, it } from "vitest";
import { Events } from "../src/events.ts";
import { LiveWork } from "../src/live-work.ts";

const step = { messageId: 1, botId: "b", bot: "Kit", source: "code", tool: "run", input: {} };

it("shows a step while it runs and what came of it", () => {
  const work = new LiveWork(new Events());
  const finish = work.start("chat", step);
  expect(work.list("chat")).toMatchObject([{ tool: "run", status: "running", result: "" }]);
  finish("done", "x".repeat(9000));
  const [done] = work.list("chat");
  expect(done?.status).toBe("done");
  expect(done?.result).toHaveLength(4000);
  expect(work.list("another chat")).toEqual([]);
});

it("forgets old steps and old chats", () => {
  const work = new LiveWork(new Events());
  for (let n = 0; n < 60; n++) work.start("chat", step);
  expect(work.list("chat")).toHaveLength(40);
  const finish = work.start("gone", step);
  for (let n = 0; n < 60; n++) work.start(`chat ${n}`, step);
  finish("done", "");
  expect(work.list("gone")).toEqual([]);
});

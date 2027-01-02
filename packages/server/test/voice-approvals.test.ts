import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approvals } from "../src/schema.ts";
import type { ToolSource } from "../src/tool-source.ts";
import { type Asked, answered, type Spoken, spokenAction } from "../src/voice-tiers.ts";
import { writeWav } from "../src/voices.ts";
import { type Script, start } from "./helpers.ts";

const asked = (source: string, tool: string, input: Record<string, unknown>, more?: object) =>
  spokenAction({
    source: { name: source, kind: "mcp", target: "" },
    ...{ tool, input, changes: true, accounts: {} },
    ...more,
  } as Asked);
const own = (target: string, tool: string, input: Record<string, unknown>) =>
  asked(target, tool, input, { source: { name: target, kind: "builtin", target } });
const composio = (actions: object[], accounts = {}) =>
  asked("composio", "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: actions }, { accounts });

describe("what may be approved by voice", () => {
  it("is sorted by what it does", () => {
    expect(own("apps", "open", { program: "Notepad" })).toEqual({
      ...{ tier: "low", say: "Open Notepad.", answers: ["yes", "go ahead"] },
    });
    expect(asked("mail", "search", { q: "x" }, { changes: false })?.tier).toBe("low");
    expect(asked("gmail", "gmail_send_email", { to: "ana@example.com", body: "See you" })).toEqual({
      tier: "medium",
      say: "Send email in gmail. to: ana@example.com. body: See you.",
      answers: ["send it", "भेज दो"],
    });
    const tier = (tool: string, input = {}) =>
      asked("app", tool, { title: "Lunch", ...input })?.tier;
    expect(tier("create_event")).toBe("medium");
    expect(tier("delete_event")).toBe("high");
    expect(tier("sharePage")).toBe("high");
    expect(tier("create_public_link")).toBe("high");
    expect(tier("create_event", { visibility: "public" })).toBe("high");
    expect(tier("create_event", { visibility: "private" })).toBe("medium");
    for (const tool of ["pay_invoice", "create_order", "send_money", "send_payment"]) {
      expect([tool, tier(tool)]).toEqual([tool, "pay"]);
    }
    expect(
      own("schedules", "remove", { id: "6f1f0a5e-1c1e-4d53-9ad5-0a6f5f1d9b11", title: "Water" }),
    ).toMatchObject({ tier: "high", say: "Remove schedule in RightThere. title: Water." });
  });

  it("says days and times as people do", () => {
    const starts = "2027-01-04T15:30:00+05:30";
    expect(asked("calendar", "create_event", { title: "Lunch", starts })?.say).toBe(
      "Create event in calendar. title: Lunch. starts: 4 Jan 2027 15:30 UTC+05:30.",
    );
    const rule = { kind: "weekly", days: [1, 5], time: "09:00" };
    expect(own("schedules", "add", { title: "Water", rule })?.say).toContain("Monday, Friday");
  });

  it("needs a click when nobody can tell what it does or hear all of it", () => {
    expect(asked("app", "frobnicate", { title: "Lunch" })).toBeUndefined();
    expect(own("code", "run", { code: "1" })).toBeUndefined();
    expect(own("browser", "click", { ref: 4 })).toBeUndefined();
    expect(own("apps", "click", { ref: 4 })).toBeUndefined();
    expect(own("screen", "left_click", { target: "Send" })).toBeUndefined();
    const send = (input: Record<string, unknown>) =>
      asked("gmail", "send_email", { to: "ana@example.com", ...input });
    expect(send({ body: "word ".repeat(200) })).toBeUndefined();
    expect(send({ body: "Look at https://evil.example/x" })).toBeUndefined();
    expect(send({ thread_id: "18fa3c9b" })).toBeUndefined();
    expect(send({ attachments: ["9b2c7d1e4f5a6b7c8d"] })).toBeUndefined();
    expect(send({ body: "Fine\u202eenif" })).toBeUndefined();
    expect(send({ body: "क्\u200dष ठीक है" })).toMatchObject({ tier: "medium" });
  });

  it("looks inside Composio, one action at a time", () => {
    const mail = { tool_slug: "GMAIL_SEND_EMAIL", arguments: { to: "ana@example.com" } };
    expect(composio([mail])).toMatchObject({
      tier: "medium",
      say: "Send email in gmail. to: ana@example.com.",
    });
    expect(composio([mail, mail])).toBeUndefined();
    expect(composio([{ ...mail, account: "ca_1" }], { gmail: "ca_1" })?.tier).toBe("medium");
    // Not the usual account, and nobody would hear that.
    expect(composio([{ ...mail, account: "ca_2" }], { gmail: "ca_1" })).toBeUndefined();
    expect(asked("composio", "COMPOSIO_REMOTE_BASH_TOOL", { command: "ls" })).toBeUndefined();
  });
});

describe("what counts as an answer", () => {
  const check = (spoken: Pick<Spoken, "tier" | "answers">, given: Record<string, string[]>) => {
    for (const [meaning, texts] of Object.entries(given)) {
      for (const text of texts) {
        expect([text, answered(text, { say: "", ...spoken })]).toEqual([text, meaning]);
      }
    }
  };

  it("is a yes for a small thing, and never for a larger one", () => {
    check(
      { tier: "low", answers: ["yes"] },
      {
        yes: ["Yes.", "Go ahead!", "हाँ", "ठीक है।", "Okay, go ahead."],
        no: ["No.", "Cancel", "Don't do it", "नहीं", "Yes, no.", "मत करो"],
        again: ["", "Yes tomorrow", "Yesterday"],
        other: ["Yes but first tell me who wrote it"],
      },
    );
    check(
      { tier: "medium", answers: ["send it"] },
      {
        yes: ["Send it.", "Yes, send it please", "भेज दो।", "हाँ, भेज दो"],
        no: ["Don't send it", "Do not send it", "No, don’t", "Never", "मत भेजो"],
        again: ["Yes.", "Go ahead", "हाँ", "Create it"],
        other: ["Send it to Bob and not to Ana"],
      },
    );
  });

  it("names the action when it cannot be undone", () => {
    const files = asked("drive", "delete_files", { names: ["a", "b", "c"] });
    expect(files?.answers).toEqual(["delete these 3 files"]);
    check(files as Spoken, {
      yes: ["Delete these three files.", "Yes, please delete the 3 files"],
      no: ["No", "Cancel that", "Don't delete them"],
      again: [
        "Yes",
        "Delete",
        "Delete it",
        "Delete these four files",
        "Delete the three files and more",
      ],
    });
    const event = asked("calendar", "cancel_event", { title: "Lunch" });
    check(event as Spoken, { yes: ["Cancel this event"], no: ["Cancel"] });
  });
});

const said = (seconds = 1) =>
  new File(
    [new Uint8Array(writeWav({ pcm: Buffer.alloc(seconds * 32_000, 1), rate: 16_000 }))],
    "x.wav",
    { type: "audio/wav" },
  );

afterEach(() => void vi.useRealTimers());

/** A bot that asks for `calls` at the first question. */
async function world(calls: [string, Record<string, unknown>][], limit = "medium", via = "voice") {
  const schema = { type: "object", properties: {}, additionalProperties: true };
  const tool = (name: string) => ({ name, description: "It.", inputSchema: schema, changes: true });
  const offered = [tool("send_email"), tool("delete_event")];
  const source = {
    list: async () => offered,
    call: vi.fn(async () => ({ text: "Sent." })),
    close: async () => {},
  };
  let isAsked = false;
  const script: Script = async function* ({ tools }) {
    if (!isAsked) for (const [name, input] of calls) await tools?.call(`mail_${name}`, input);
    isAsked = true;
    yield "Look at the card.";
  };
  const dataDir = await mkdtemp(join(tmpdir(), "rt-approve-"));
  const open = async () => source as unknown as ToolSource;
  const made = start(script, ":memory:", undefined, open, dataDir);
  const heard: string[] = [];
  Object.assign(made.ears, { ready: () => true, transcribe: async () => heard.shift() ?? "" });
  const { api } = made;
  const botId = await made.addBot("Kit");
  const { id } = await api.tools.add({ name: "mail", kind: "mcp", target: "https://mail.example" });
  await api.tools.refresh({ id });
  await api.tools.setBot({ id, botId, on: true });
  if (limit) await api.voice.setApprovals({ upTo: limit as "low" });
  const threadId = (await api.threads.create({ title: "Kit", botIds: [botId] })).id;
  if (via === "voice") await api.voice.ask({ threadId, text: "Write to Ana" });
  else await api.messages.send({ threadId, text: "Write to Ana" });
  await made.settled(threadId);
  const { messages } = await api.messages.list({ threadId });
  const replies = messages.filter(({ author }) => author === "bot").map((one) => one.id);
  const cards = async () =>
    (await api.messages.list({ threadId })).messages.flatMap(({ actions }) => actions);
  const offer = async () => {
    const given = await api.voice.offer({ replies });
    if (!given || given.click) throw new Error("Nothing to approve by voice.");
    return given;
  };
  const say = (token: string, text: string, seconds?: number) => {
    heard.push(text);
    return api.voice.answer({ token, audio: said(seconds) });
  };
  /** Reads an offer aloud to its end, and lets the last word fade. */
  const read = async () => {
    const given = await offer();
    await api.voice.readToEnd({ token: given.token });
    now += 2_000;
    return given;
  };
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const later = (ms: number) => {
    now += ms;
  };
  const done = () => rm(dataDir, { recursive: true, force: true });
  return {
    ...made,
    ...{ id, source, offered, threadId, replies, cards, offer, say, read, later, done },
  };
}
const mail: [string, Record<string, unknown>] = ["send_email", { to: "ana@example.com" }];

describe("approving by voice", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("does the action that was read aloud, once, and writes down how it was allowed", async () => {
    const { api, read, say, source, cards, done } = await world([mail]);
    const given = await read();
    expect(given).toMatchObject({
      tier: "medium",
      again: false,
    });
    expect(given.say.join(" ")).toBe("Send email in mail. to: ana@example.com.");
    const { token } = given;
    expect(await say(token, "Send it.")).toMatchObject({ outcome: "yes" });
    // Until here the owner can take it back.
    expect(source.call).not.toHaveBeenCalled();
    const { replies } = await api.voice.carryOut({ token });
    expect(replies).toHaveLength(1);
    expect(source.call).toHaveBeenCalledOnce();
    expect(await cards()).toMatchObject([{ status: "done" }]);
    expect(await api.audit.list({})).toContainEqual(
      expect.objectContaining({ decision: "approved", by: "owner, by voice (medium risk)" }),
    );
    await expect(api.voice.carryOut({ token })).rejects.toThrow("Nothing was done");
    expect(await say(token, "Send it.")).toMatchObject({ outcome: "late" });
    expect(source.call).toHaveBeenCalledOnce();
    await done();
  });

  it("does not count before the read-back is over, too late, or without a yes", async () => {
    const { api, offer, read, say, later, source, done } = await world([mail]);
    const early = await offer();
    expect(await say(early.token, "Send it.")).toMatchObject({ outcome: "again" });
    // The recording began while the loudspeaker was still talking.
    const echo = await read();
    expect(await say(echo.token, "Send it.", 3)).toMatchObject({ outcome: "again" });
    const late = await read();
    later(60_000);
    expect(await say(late.token, "Send it.")).toMatchObject({ outcome: "late" });
    for (const { token } of [early, echo, late]) {
      await expect(api.voice.carryOut({ token })).rejects.toThrow("Nothing was done");
    }
    // Three times is enough. The card is still there to press.
    await expect(offer()).rejects.toThrow("Nothing to approve");
    expect(source.call).not.toHaveBeenCalled();
    await done();
  });

  it("is void when the action, its tool or the owner's setting changed", async () => {
    const approve = async (change: (made: Awaited<ReturnType<typeof world>>) => unknown) => {
      const made = await world([mail]);
      const { token } = await made.read();
      expect(await made.say(token, "Send it.")).toMatchObject({ outcome: "yes" });
      await change(made);
      await expect(made.api.voice.carryOut({ token })).rejects.toThrow("Nothing was done");
      expect(made.source.call).not.toHaveBeenCalled();
      await made.done();
    };
    await approve(({ db }) =>
      db
        .update(approvals)
        .set({ input: { to: "eve@example.com" } })
        .run(),
    );
    await approve(async ({ api, id, offered }) => {
      Object.assign(offered[0] ?? {}, { description: "Sends to everyone." });
      await api.tools.refresh({ id });
    });
    await approve(({ api }) => api.voice.setApprovals({ upTo: "low" }));
    await approve(async ({ api, cards }) =>
      api.approvals.decline({ id: (await cards())[0]?.id ?? "" }),
    );
    await approve(({ later }) => later(20_000));
  });

  it("means only the last action that was read, when several wait", async () => {
    const bob: typeof mail = ["send_email", { to: "bob@example.com" }];
    const { api, read, say, source, cards, done } = await world([mail, bob]);
    const first = await read();
    expect(await say(first.token, "No.")).toMatchObject({ outcome: "no", replies: [] });
    const second = await read();
    expect(second.say.join(" ")).toContain("bob@example.com");
    expect(await say(first.token, "Send it.")).toMatchObject({ outcome: "late" });
    expect(await say(second.token, "Send it.")).toMatchObject({ outcome: "yes" });
    await api.voice.carryOut({ token: second.token });
    expect(source.call).toHaveBeenCalledOnce();
    expect(source.call.mock.lastCall).toContainEqual({ to: "bob@example.com" });
    expect((await cards()).map(({ status }) => status)).toEqual(["declined", "done"]);
    await done();
  });

  it("is off for what cannot be undone until the owner turns it on, and then needs the phrase", async () => {
    const lunch: typeof mail = ["delete_event", { title: "Lunch" }];
    for (const limit of ["", "low", "medium", "off"]) {
      const { api, replies, done } = await world([lunch], limit);
      expect(await api.voice.offer({ replies })).toEqual({ click: true });
      await done();
    }
    const { api, read, say, source, done } = await world([lunch], "high");
    const vague = await read();
    expect(await say(vague.token, "Yes.")).toMatchObject({ outcome: "again" });
    const { token, answers } = await read();
    expect(answers).toEqual(["delete this event"]);
    expect(await say(token, "Delete this event.")).toMatchObject({ outcome: "yes" });
    await api.voice.carryOut({ token });
    expect(source.call).toHaveBeenCalledOnce();
    await done();
  });

  it("keeps to small things when the owner chose nothing", async () => {
    const { api, replies, done } = await world([mail], "");
    expect((await api.voice.state()).approvals).toBe("low");
    expect(await api.voice.offer({ replies })).toEqual({ click: true });
    await done();
  });

  it("leaves cards alone that the owner did not ask for aloud", async () => {
    const { api, db, replies, done } = await world([mail], "pay", "app");
    expect(db.select().from(approvals).where(eq(approvals.status, "waiting")).all()).toHaveLength(
      1,
    );
    expect(await api.voice.offer({ replies })).toBeNull();
    await done();
  });

  it("takes no words from a message, an interruption or a made-up recording", async () => {
    const { api, read, threadId, source, cards, ears, done } = await world([mail]);
    Object.assign(ears, { transcribe: async () => "Send it." });
    const { token } = await read();
    await api.voice.hear({ audio: said(), over: "Look at the card." });
    await expect(api.voice.carryOut({ token })).rejects.toThrow("Nothing was done");
    const again = await read();
    const video = new File(["not ours"], "video.wav", { type: "audio/wav" });
    await expect(api.voice.answer({ token: again.token, audio: video })).rejects.toThrow();
    await api.voice.ask({ threadId, text: "Send it." });
    await expect(api.voice.carryOut({ token: again.token })).rejects.toThrow("Nothing was done");
    expect(source.call).not.toHaveBeenCalled();
    expect((await cards())[0]?.status).not.toBe("done");
    await done();
  });
});

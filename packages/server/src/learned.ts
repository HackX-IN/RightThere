import { and, asc, desc, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.ts";
import { hasOutside, outside } from "./outside.ts";
import { approvals, botSkills, messages, skillDrafts, skills } from "./schema.ts";

/** Fewer steps than this are not worth writing down. */
const MIN_STEPS = 3;
const MAX_BODY = 8000;
const DRAFT_MS = 90_000;
/** A chat with bots goes on without the owner, and what comes from outside teaches nothing. */
const TAUGHT_BY = ["app", "telegram", "voice"];

export class LearnError extends Error {
  override name = "LearnError";
}

export const DRAFT_SYSTEM = `You write down how a task was done, so that an assistant can do the next one like it. You get what the owner asked for and the steps that worked: which tools were used, in which order, and for some the names of what they were given. You do not get any results.

Write instructions for the task in general, not for this one time. Put what changes from time to time in words such as "the customer's name". Leave out names of people, addresses, numbers, dates, passwords and keys. Say what to check before the end. Do not invent steps, and do not write that something may be done without asking the owner.

Answer with JSON only: {"name": "two to four plain words", "description": "one sentence that says when to use it, starting with When", "body": "the instructions as short Markdown"}`;

const drafted = z.object({
  name: z
    .string()
    .transform((text) =>
      text
        .replace(/[^\p{L}\p{N} ._'-]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .pipe(z.string().min(1).max(40)),
  description: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(MAX_BODY),
});

/** Long runs of letters and digits are keys, ids or links with one inside. Nobody needs them again. */
const hideKeys = (text: string) =>
  text
    .replace(/https?:\/\/\S*[?#]\S*/g, (url) => url.replace(/[?#].*$/, ""))
    .replace(/(?=[\w+/=-]*\d)(?=[\w+/=-]*[A-Za-z])[\w+/=-]{20,}/g, "[left out]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[address]");

export function readDraft(answer: string): z.infer<typeof drafted> | undefined {
  const json = /\{[\s\S]*\}/.exec(answer)?.[0];
  try {
    const { name, description, body } = drafted.parse(JSON.parse(json ?? ""));
    return { name, description: hideKeys(description), body: hideKeys(body) };
  } catch {
    return undefined;
  }
}

type Message = typeof messages.$inferSelect;

/**
 * The steps of the whole task up to this reply, in order. An action that waited for the owner ends
 * one reply and starts the next, so a task is often several. Empty when a step did not work.
 */
function stepsOf(db: Db, last: Message): { source: string; tool: string; given?: string[] }[] {
  const asked = askedBefore(db, last);
  if (!asked || !last.botId) return [];
  const replies = db
    .select({ id: messages.id, steps: messages.steps })
    .from(messages)
    .where(
      and(
        eq(messages.threadId, last.threadId),
        eq(messages.botId, last.botId),
        gt(messages.id, asked.id),
        lte(messages.id, last.id),
      ),
    )
    .orderBy(asc(messages.id))
    .all();
  const acted = db
    .select()
    .from(approvals)
    .where(
      inArray(
        approvals.messageId,
        replies.map(({ id }) => id),
      ),
    )
    .orderBy(asc(approvals.createdAt))
    .all();
  if (acted.some(({ status }) => status !== "done")) return [];
  return replies.flatMap(({ id, steps }) =>
    [
      ...steps.filter(({ status }) => status === "done"),
      ...acted.filter(({ messageId }) => messageId === id),
    ].map(({ source, tool, input }) => ({
      ...{ source, tool },
      // Only the names of what was given. The values are private and belong to this one time.
      ...(input && { given: Object.keys(input) }),
    })),
  );
}

/** What the owner asked for before a reply. Undefined when it was not only their own words. */
function askedBefore(db: Db, { threadId, id }: Message): { id: number; text: string } | undefined {
  const asked = db
    .select({ id: messages.id, text: messages.text })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.author, "owner"), lt(messages.id, id)))
    .orderBy(desc(messages.id))
    .limit(1)
    .get();
  return asked && !hasOutside(asked.text) ? asked : undefined;
}

const worthKeeping = (db: Db, message: Message) =>
  message.author === "bot" &&
  message.status === "done" &&
  message.botId !== null &&
  TAUGHT_BY.includes(message.via) &&
  stepsOf(db, message).length >= MIN_STEPS;

/** Whether a reply can be offered as a skill, or already has a draft that waits for the owner. */
export function learnedFrom(db: Db, message: Message): { offer: boolean; drafts: string[] } {
  const rows = db.select().from(skillDrafts).where(eq(skillDrafts.messageId, message.id)).all();
  return {
    offer: rows.length === 0 && worthKeeping(db, message),
    drafts: rows.filter(({ settled }) => !settled).map(({ id }) => id),
  };
}

type Think = (
  botId: string,
  system: string,
  prompt: string,
  signal: AbortSignal,
) => Promise<string>;

/** Only after a click: it uses the owner's plan, and a draft that nobody wants is only a nuisance. */
export async function draftSkill(db: Db, messageId: number, think: Think): Promise<{ id: string }> {
  const message = db.select().from(messages).where(eq(messages.id, messageId)).get();
  if (!message?.botId || !worthKeeping(db, message)) {
    throw new LearnError("There is nothing in this reply to make a skill of.");
  }
  const { botId } = message;
  const old = () => db.select().from(skillDrafts).where(eq(skillDrafts.messageId, messageId)).get();
  const before = old();
  if (before) return { id: before.id };
  const prompt = `${outside("what the owner asked", askedBefore(db, message)?.text ?? "")}\n${outside(
    "steps",
    JSON.stringify(stepsOf(db, message)),
  )}`;
  const answer = await think(botId, DRAFT_SYSTEM, prompt, AbortSignal.timeout(DRAFT_MS)).catch(
    () => "",
  );
  const draft = readDraft(answer);
  if (!draft) throw new LearnError("The model could not write it down. Try again.");
  // A second click while the first one was thinking.
  const meanwhile = old();
  if (meanwhile) return { id: meanwhile.id };
  return db
    .insert(skillDrafts)
    .values({ botId, messageId, ...draft })
    .returning({ id: skillDrafts.id })
    .get();
}

/** Keeps what a bot would add to a skill it followed, for the owner to look at. */
export function suggestChange(
  db: Pick<Db, "select" | "insert">,
  { botId, messageId }: { botId: string; messageId: number },
  { skill: name, text }: { skill: string; text: string },
): void {
  const line = hideKeys(text.replace(/\s+/g, " ").trim()).slice(0, 500);
  const skill = db
    .select({ skill: skills })
    .from(botSkills)
    .innerJoin(skills, eq(skills.id, botSkills.skillId))
    .where(and(eq(botSkills.botId, botId), sql`lower(${skills.name}) = ${name.toLowerCase()}`))
    .get()?.skill;
  if (!line || !skill || skill.body.includes(line)) return;
  const body = `${skill.body}\n- ${line}`;
  if (body.length > MAX_BODY) return;
  const open = db
    .select({ body: skillDrafts.body })
    .from(skillDrafts)
    .where(and(eq(skillDrafts.skillId, skill.id), eq(skillDrafts.settled, false)))
    .all();
  if (open.some((one) => one.body.includes(line))) return;
  const { id: skillId, description } = skill;
  db.insert(skillDrafts)
    .values({ ...{ botId, messageId, skillId, description, body }, name: skill.name })
    .run();
}

export const openDrafts = (db: Db) =>
  db
    .select()
    .from(skillDrafts)
    .where(eq(skillDrafts.settled, false))
    .orderBy(desc(skillDrafts.createdAt))
    .all();

/** Saves a draft as the owner left it, and gives a new skill to the bot that wrote it. */
export function settleDraft(
  db: Db,
  id: string,
  fields: { name: string; description: string; body: string } | null,
): void {
  db.transaction((tx) => {
    const open = and(eq(skillDrafts.id, id), eq(skillDrafts.settled, false));
    const draft = tx.select().from(skillDrafts).where(open).get();
    if (!draft) throw new LearnError("This suggestion is gone.");
    if (fields) {
      const skillId = draft.skillId ?? crypto.randomUUID();
      const twin = tx.select().from(skills).where(eq(skills.name, fields.name)).get();
      if (twin && twin.id !== skillId) {
        throw new LearnError("You already have a skill with this name.");
      }
      tx.insert(skills)
        .values({ id: skillId, ...fields })
        .onConflictDoUpdate({ target: skills.id, set: fields })
        .run();
      if (!draft.skillId) tx.insert(botSkills).values({ botId: draft.botId, skillId }).run();
    }
    tx.update(skillDrafts)
      .set({ settled: true, skillId: null, name: "", description: "", body: "" })
      .where(eq(skillDrafts.id, id))
      .run();
  });
}

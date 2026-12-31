import { ORPCError } from "@orpc/server";
import { desc, eq, getTableColumns, lt } from "drizzle-orm";
import { z } from "zod";
import { ACCOUNT_ID, COMPOSIO_APPS } from "./app-catalog.ts";
import { withoutThinking } from "./chat.ts";
import { readComposioAnswer } from "./composio.ts";
import { outside } from "./outside.ts";
import { ownerRule, RULE_SYSTEM, readRule } from "./owner-rules.ts";
import { base, id } from "./rpc.ts";
import { approvals, auditLog, auditWords, bots, ownerRules } from "./schema.ts";
import { MAX_DESCRIPTION } from "./tool-settings.ts";

const AUDIT_PAGE = 100;
const MAX_RULES = 50;
const RULE_MS = 60_000;
const secret = z
  .string()
  .trim()
  .max(4000)
  .regex(/^[!-~]*$/, "This key has characters no key has.");
/** Only the app that holds the access key can answer, so this is the owner. */
const OWNER = "owner, in the app";

const app = z.enum(COMPOSIO_APPS.map(({ slug }) => slug));

function done({ status, result }: { status: string; result: string }): string {
  // The page shows the message of a conflict. Composio's own words say what it did not accept.
  if (status !== "done") {
    throw new ORPCError("CONFLICT", { message: `Composio said: ${result.slice(0, 300)}` });
  }
  return result;
}

export const toolRoutes = {
  list: base.handler(({ context: { toolSettings } }) => toolSettings.list()),
  programs: base.handler(({ context: { toolSettings } }) => toolSettings.programs()),
  /** Programs on this computer that the owner may put on a bot's list. None where bots use none. */
  installed: base.handler(
    async ({ context: { apps }, signal }) => (await apps?.startable(signal)) ?? [],
  ),
  /** Takes an address or the text of an OpenAPI description. */
  readApi: base
    .input(z.object({ source: z.string().trim().min(1).max(MAX_DESCRIPTION) }))
    .handler(({ context: { toolSettings }, input }) => toolSettings.readApi(input.source)),
  add: base
    .input(
      z.object({
        name: z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9_]{0,19}$/, "Use up to 20 small letters, digits and _."),
        kind: z.enum(["mcp", "program", "openapi"]),
        target: z.string().trim().min(1).max(500),
        description: z.string().max(MAX_DESCRIPTION).optional(),
        key: secret.optional(),
      }),
    )
    .handler(async ({ context: { toolSettings, events }, input }) => {
      const added = await toolSettings.add(input);
      events.changed();
      return { id: added };
    }),
  /** Connects Composio, or says where the owner signs in first. */
  connect: base
    .input(z.object({ origin: z.string().max(300) }))
    .handler(async ({ context: { toolSettings, events, origins }, input, signal }) => {
      if (!origins.includes(input.origin)) throw new ORPCError("BAD_REQUEST");
      const result = await toolSettings.connect(input.origin, signal);
      events.changed();
      return result;
    }),
  allowReading: base
    .input(z.object({ id }))
    .handler(async ({ context: { toolSettings, events }, input, signal }) => {
      await toolSettings.allowReading(input.id, signal);
      events.changed();
    }),
  remove: base.input(z.object({ id })).handler(async ({ context, input }) => {
    await context.toolSettings.remove(input.id);
    context.events.changed();
  }),
  /** Connects again and reads what the source offers now. */
  refresh: base
    .input(z.object({ id }))
    .handler(({ context: { toolSettings }, input, signal }) =>
      toolSettings.refresh(input.id, signal),
    ),
  setKey: base
    .input(z.object({ id, key: secret.min(1) }))
    .handler(({ context: { toolSettings }, input }) => toolSettings.setKey(input.id, input.key)),
  /** Returns the page of the other service where the owner signs in. */
  signIn: base
    .input(z.object({ id, origin: z.string().max(300) }))
    .handler(async ({ context: { toolSettings, origins }, input }) => {
      if (!origins.includes(input.origin)) throw new ORPCError("BAD_REQUEST");
      return { url: (await toolSettings.startSignIn(input.id, input.origin)) ?? null };
    }),
  /** The accounts that are connected in Composio, for every app on its page. */
  composioAccounts: base
    .input(z.object({ id }))
    .handler(async ({ context: { toolbox }, input }) => {
      try {
        return await toolbox.accounts.list(input.id);
      } catch (error) {
        const said = error instanceof Error ? error.message : "";
        throw new ORPCError("CONFLICT", { message: `Composio said: ${said}` });
      }
    }),
  /** The account to always use for each app, when the owner chose one. */
  composioUsual: base.handler(({ context: { toolbox } }) => toolbox.usualAccounts()),
  composioUse: base
    .input(z.object({ app, account: z.string().regex(ACCOUNT_ID).nullable() }))
    .handler(({ context: { toolbox }, input }) =>
      toolbox.setUsualAccount(input.app, input.account),
    ),
  /** Asks for a new connection, and answers with the page where the owner allows it. */
  composioAdd: base
    .input(z.object({ id, app }))
    .handler(async ({ context: { toolbox }, input, signal }) => {
      const add = [{ name: input.app, action: "add" as const }];
      const { url } = readComposioAnswer(done(await toolbox.composio(input.id, add, signal)));
      if (!url) throw new ORPCError("CONFLICT", { message: "Composio gave no page to open." });
      return { url };
    }),
  composioRemove: base
    .input(z.object({ id, app, accountId: z.string().regex(/^[\w-]{1,120}$/) }))
    .handler(async ({ context: { toolbox }, input, signal }) => {
      const remove = { name: input.app, action: "remove" as const, account_id: input.accountId };
      done(await toolbox.composio(input.id, [remove], signal));
      toolbox.accounts.forget(input.id);
    }),
  setRule: base
    .input(z.object({ id, tool: z.string().max(200), rule: z.enum(["ask", "allow", "off"]) }))
    .handler(({ context: { toolbox }, input }) =>
      toolbox.setRule(input.id, input.tool, input.rule),
    ),
  setBot: base
    .input(z.object({ id, botId: id, on: z.boolean() }))
    .handler(({ context: { toolSettings, events }, input }) => {
      toolSettings.setBot(input.id, input.botId, input.on);
      events.changed();
    }),
};

export const approvalRoutes = {
  /** Answers only when the action has finished. The chat shows the steps in between. */
  approve: base
    .input(z.object({ id: z.uuid(), forTask: z.boolean().optional() }))
    .handler(({ context: { chat, toolbox }, input }) => {
      if (input.forTask) toolbox.allowForTask(input.id);
      return chat.approve(input.id, OWNER).then(() => {});
    }),
  /** Whether to offer that this bot need not ask for this any more. */
  offersAlways: base
    .input(z.object({ id: z.uuid() }))
    .handler(({ context: { toolbox }, input }) => toolbox.offersAlways(input.id)),
  /** From now on, for this bot only. The waiting action still needs its own answer. */
  allowForBot: base
    .input(z.object({ id: z.uuid() }))
    .handler(({ context: { toolbox }, input }) => toolbox.allowForBot(input.id)),
  allowedForBots: base.handler(({ context: { toolbox } }) => toolbox.allowedForBots()),
  askAgainFor: base
    .input(z.object({ botId: id, sourceId: id, tool: z.string().max(200) }))
    .handler(({ context: { toolbox }, input }) =>
      toolbox.askAgainFor(input.botId, input.sourceId, input.tool),
    ),
  decline: base
    .input(z.object({ id }))
    .handler(({ context: { chat }, input }) => void chat.decline(input.id, OWNER)),
  /** The model's plain words about a waiting action. The arguments stay the thing to read. */
  explain: base
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context: { chat }, input }) => ({ text: await chat.explain(input.id) })),
  /** The owner's own click, on the record of an action that opened a program. */
  closeProgram: base
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context: { toolbox, apps }, input }) => ({
      closed: (await apps?.closeOpened(toolbox.openedProgram(input.id))) ?? null,
    })),
};

const about = z.object({
  /** Null is every bot. */
  botId: id.nullable(),
  text: z.string().trim().min(3).max(300),
});

export const ruleRoutes = {
  list: base.handler(({ context: { db } }) =>
    db.select().from(ownerRules).orderBy(ownerRules.createdAt).all(),
  ),
  /** What a sentence would become. Nothing is saved. */
  draft: base.input(about).handler(async ({ context: { db, chat }, input, signal }) => {
    const any = db.select({ id: bots.id }).from(bots).orderBy(bots.createdAt).get();
    const botId = input.botId ?? any?.id;
    if (!botId) throw new ORPCError("NOT_FOUND");
    const late = AbortSignal.any([AbortSignal.timeout(RULE_MS), ...(signal ? [signal] : [])]);
    const answer = await chat
      .quick(botId, RULE_SYSTEM, outside("sentence", input.text), late)
      .catch(() => {
        throw new ORPCError("CONFLICT", { message: "The bot's model did not answer. Try again." });
      });
    const rule = readRule(withoutThinking(answer));
    if (!rule) {
      throw new ORPCError("CONFLICT", {
        message: "This did not become a rule. Say what a bot must never do, or must ask you first.",
      });
    }
    return rule;
  }),
  /** Only the owner's click gets here. What it says is checked again, and can only limit. */
  add: base
    .input(about.extend({ rule: ownerRule }))
    .handler(({ context: { db, events }, input }) => {
      if (db.select({ id: ownerRules.id }).from(ownerRules).all().length >= MAX_RULES) {
        throw new ORPCError("CONFLICT", { message: `${MAX_RULES} rules are the most.` });
      }
      db.insert(ownerRules).values(input).run();
      events.changed();
    }),
  remove: base.input(z.object({ id })).handler(({ context: { db, events }, input }) => {
    db.delete(ownerRules).where(eq(ownerRules.id, input.id)).run();
    events.changed();
  }),
};

export const auditRoutes = {
  list: base
    .input(z.object({ before: z.int().positive().optional() }))
    .handler(({ context: { db }, input }) =>
      db
        .select({ ...getTableColumns(auditLog), shown: approvals.input, words: auditWords.text })
        .from(auditLog)
        .leftJoin(auditWords, eq(auditWords.auditId, auditLog.id))
        .leftJoin(approvals, eq(approvals.id, auditLog.approvalId))
        .where(input.before ? lt(auditLog.id, input.before) : undefined)
        .orderBy(desc(auditLog.id))
        .limit(AUDIT_PAGE)
        .all(),
    ),
};

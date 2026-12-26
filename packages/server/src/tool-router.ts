import { ORPCError } from "@orpc/server";
import { desc, lt } from "drizzle-orm";
import { z } from "zod";
import { COMPOSIO_APPS } from "./app-catalog.ts";
import { readComposioAnswer } from "./composio.ts";
import { base, id } from "./rpc.ts";
import { auditLog } from "./schema.ts";
import { MAX_DESCRIPTION } from "./tool-settings.ts";

const AUDIT_PAGE = 100;
const secret = z
  .string()
  .trim()
  .max(4000)
  .regex(/^[!-~]*$/, "This key has characters no key has.");
/** Only the app that holds the access key can answer, so this is the owner. */
const OWNER = "owner, in the app";

export const toolRoutes = {
  list: base.handler(({ context: { toolSettings } }) => toolSettings.list()),
  programs: base.handler(({ context: { toolSettings } }) => toolSettings.programs()),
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
  connectComposio: base
    .input(z.object({ id, app: z.enum(COMPOSIO_APPS.map(({ slug }) => slug)) }))
    .handler(async ({ context: { toolbox }, input, signal }) => {
      const { status, result } = await toolbox.connectComposio(input.id, input.app, signal);
      if (status !== "done") {
        throw new ORPCError("BAD_REQUEST", { message: "Composio did not answer. Try again." });
      }
      return readComposioAnswer(result);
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
      return chat.approve(input.id, OWNER);
    }),
  decline: base
    .input(z.object({ id }))
    .handler(({ context: { chat }, input }) => chat.decline(input.id, OWNER)),
  /** The owner's own click, on the record of an action that opened a program. */
  closeProgram: base
    .input(z.object({ id: z.uuid() }))
    .handler(async ({ context: { toolbox, apps }, input }) => ({
      closed: (await apps?.closeOpened(toolbox.openedProgram(input.id))) ?? null,
    })),
};

export const auditRoutes = {
  list: base
    .input(z.object({ before: z.int().positive().optional() }))
    .handler(({ context: { db }, input }) =>
      db
        .select()
        .from(auditLog)
        .where(input.before ? lt(auditLog.id, input.before) : undefined)
        .orderBy(desc(auditLog.id))
        .limit(AUDIT_PAGE)
        .all(),
    ),
};

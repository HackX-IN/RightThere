import { and, asc, eq, inArray } from "drizzle-orm";
import { COMPOSIO, isComposio } from "./app-catalog.ts";
import type { Db } from "./db.ts";
import { guardedFetch, isLocalHost } from "./guarded-fetch.ts";
import { McpSource, readPrograms } from "./mcp.ts";
import { OpenApiSource, readOpenApi } from "./openapi.ts";
import { type ShownProgram, showProgram, unpinnedPackage } from "./program-look.ts";
import { bots, botToolSources, settings, toolSources, tools } from "./schema.ts";
import type { SignIns } from "./sign-in.ts";
import { NotStartedError, type ToolSource } from "./tool-source.ts";
import { GIVEN, type SourceRow, type Toolbox, ToolboxError } from "./toolbox.ts";
import type { Vault } from "./vault.ts";

export const MAX_DESCRIPTION = 5 * 1024 * 1024;

/** How the sources in the database are opened. */
export function sourceOpener(
  vault: Vault,
  signIns: SignIns,
  dataDir: string,
  builtins: Record<string, ToolSource> = {},
) {
  return async ({ id, kind, target, description }: SourceRow): Promise<ToolSource> => {
    if (kind === "builtin") {
      const part = builtins[target];
      if (!part) throw new NotStartedError("This part of RightThere is not available here.");
      return part;
    }
    if (kind === "claude") {
      throw new NotStartedError("This connection is no longer offered. Connect it with Composio.");
    }
    if (kind === "program") {
      const programs = await readPrograms(dataDir);
      const program = Object.hasOwn(programs, target) ? programs[target] : undefined;
      if (!program)
        throw new NotStartedError(`"${target}" is not in the list of allowed programs.`);
      return McpSource.program(program);
    }
    const key = vault.get(`tool.${id}.key`);
    if (kind === "openapi") return new OpenApiSource(readOpenApi(description), target, key);
    if (key) return McpSource.http({ url: target, headers: { Authorization: `Bearer ${key}` } });
    if (signIns.isSignedIn(id)) return McpSource.http({ url: target, auth: signIns.provider(id) });
    return McpSource.http({ url: target });
  };
}

/** Makes our own tools known. A new one is on for every bot, unless it is one of `GIVEN`. The gate treats them like all others. */
export async function addBuiltins(db: Db, toolbox: Toolbox, names: string[]): Promise<void> {
  for (const target of names) {
    const old = db
      .select()
      .from(toolSources)
      .where(and(eq(toolSources.kind, "builtin"), eq(toolSources.target, target)))
      .get();
    const taken = db.select().from(toolSources).where(eq(toolSources.name, target)).get();
    const id =
      old?.id ??
      db.transaction((tx) => {
        const row = tx
          .insert(toolSources)
          .values({ name: taken ? `rightthere_${target}` : target, kind: "builtin", target })
          .returning()
          .get();
        const given = GIVEN.has(target) ? [] : tx.select({ id: bots.id }).from(bots).all();
        for (const bot of given) {
          tx.insert(botToolSources).values({ botId: bot.id, sourceId: row.id }).run();
        }
        return row.id;
      });
    await toolbox.refresh(id);
  }
}

export type Connecting = { state: "connected"; id: string } | { state: "sign_in"; url: string };

/**
 * The apps that could once be connected directly, by the name and address that one press gave them.
 * Used once, to disconnect them (decision 53).
 */
const DIRECT: Record<string, string> = {
  gmail: "https://gmailmcp.googleapis.com/mcp/v1",
  calendar: "https://calendarmcp.googleapis.com/mcp/v1",
  drive: "https://drivemcp.googleapis.com/mcp/v1",
  notion: "https://mcp.notion.com/mcp",
  granola: "https://mcp.granola.ai/mcp",
  linear: "https://mcp.linear.app/mcp",
  clickup: "https://mcp.clickup.com/mcp",
  github: "https://api.githubcopilot.com/mcp/",
};
const RETIRED = "apps-through-composio";

/** What the owner can set up. Bots have no way to reach any of this. */
export class ToolSettings {
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #toolbox: Toolbox;
  readonly #signIns: SignIns;
  readonly #dataDir: string;

  constructor(db: Db, vault: Vault, toolbox: Toolbox, signIns: SignIns, dataDir: string) {
    this.#db = db;
    this.#vault = vault;
    this.#toolbox = toolbox;
    this.#signIns = signIns;
    this.#dataDir = dataDir;
  }

  list() {
    const offered = this.#db.select().from(tools).orderBy(asc(tools.name)).all();
    const links = this.#db.select().from(botToolSources).all();
    const secrets = new Set(this.#vault.names());
    return this.#db
      .select()
      .from(toolSources)
      .orderBy(asc(toolSources.createdAt))
      .all()
      .map(({ description: _, ...source }) => ({
        ...source,
        lapsed: this.#toolbox.lapsed(source.id),
        access: secrets.has(`tool.${source.id}.key`)
          ? ("key" as const)
          : this.#signIns.isSignedIn(source.id)
            ? ("signed_in" as const)
            : ("open" as const),
        botIds: links.filter((link) => link.sourceId === source.id).map((link) => link.botId),
        tools: offered
          .filter((tool) => tool.sourceId === source.id)
          .map(({ name, description, changes, rule }) => ({ name, description, changes, rule })),
      }));
  }

  /** Programs the owner allowed in the file, and what is wrong with that file. */
  async programs(): Promise<{ folder: string; programs: ShownProgram[]; problem?: string }> {
    const folder = this.#dataDir;
    try {
      const found = Object.entries(await readPrograms(folder));
      return { folder, programs: found.map(([name, program]) => showProgram(name, program)) };
    } catch (error) {
      return {
        folder,
        programs: [],
        problem: error instanceof Error ? error.message : "Unreadable.",
      };
    }
  }

  async add(input: {
    name: string;
    kind: SourceRow["kind"];
    target: string;
    description?: string | undefined;
    key?: string | undefined;
  }): Promise<string> {
    const target = input.kind === "program" ? input.target : serverAddress(input.target);
    if (input.kind === "openapi") readOpenApi(input.description ?? "");
    if (input.kind === "program" && !Object.hasOwn(await readPrograms(this.#dataDir), target)) {
      throw new ToolboxError("This program is not in the list of allowed programs.");
    }
    if (input.kind === "program") {
      const program = (await readPrograms(this.#dataDir))[target];
      const loose = program && unpinnedPackage(program.command, program.args);
      if (loose !== undefined) {
        throw new ToolboxError(
          `Write a version for ${loose || "the package"} in programs.json first.`,
        );
      }
    }
    const row = this.#db
      .insert(toolSources)
      .values({ name: input.name, kind: input.kind, target, description: input.description ?? "" })
      .returning()
      .get();
    if (input.key) this.#vault.set(`tool.${row.id}.key`, input.key);
    return row.id;
  }

  /**
   * Connects Composio. Answers with a page when the owner still has to sign in there; asking again
   * afterwards finishes it. It is on for every bot, and its tools ask.
   */
  async connect(origin: string, signal?: AbortSignal): Promise<Connecting> {
    const old = this.#db
      .select()
      .from(toolSources)
      .where(and(eq(toolSources.kind, "mcp"), eq(toolSources.target, COMPOSIO.address)))
      .get()?.id;
    if (old && this.#db.select().from(tools).where(eq(tools.sourceId, old)).get()) {
      return { state: "connected", id: old };
    }
    const id = old ?? this.#addComposio();
    const url = await this.#signIns.start(id, COMPOSIO.address, origin, COMPOSIO.scope);
    if (url) return { state: "sign_in", url };
    await this.refresh(id, signal);
    return { state: "connected", id };
  }

  #addComposio(): string {
    const taken = this.#db
      .select()
      .from(toolSources)
      .where(eq(toolSources.name, COMPOSIO.id))
      .get();
    return this.#db.transaction((tx) => {
      const name = taken ? `${COMPOSIO.id}_2` : COMPOSIO.id;
      const row = { name, kind: "mcp" as const, target: COMPOSIO.address };
      const { id } = tx.insert(toolSources).values(row).returning().get();
      for (const bot of tx.select({ id: bots.id }).from(bots).all()) {
        tx.insert(botToolSources).values({ botId: bot.id, sourceId: id }).run();
      }
      return id;
    });
  }

  /**
   * Disconnects the apps that were connected directly, with their saved sign-ins, the first time
   * this version starts. The owner asked for Composio to be the one place for apps.
   */
  async retireDirect(): Promise<void> {
    if (this.#db.select().from(settings).where(eq(settings.name, RETIRED)).get()) return;
    const old = this.#db
      .select()
      .from(toolSources)
      .all()
      .filter(
        ({ kind, name, target }) =>
          kind === "claude" || (kind === "mcp" && DIRECT[name.replace(/_.*$/, "")] === target),
      );
    for (const { id } of old) await this.remove(id);
    this.#vault.delete("google.client");
    this.#db.insert(settings).values({ name: RETIRED, value: "done" }).run();
  }

  /**
   * Lets Composio's looking tools run without asking. The owner presses this. Only tools that it
   * says only read; the ones that run an action keep asking.
   */
  async allowReading(id: string, signal?: AbortSignal): Promise<void> {
    if (!isComposio(this.#require(id))) throw new ToolboxError("Choose for each tool.");
    const names = await this.#toolbox.readOnly(id, signal);
    if (names.length === 0) {
      throw new ToolboxError("This service does not say which tools only read. Choose for each.");
    }
    const reads = and(
      eq(tools.sourceId, id),
      eq(tools.changes, false),
      eq(tools.rule, "ask"),
      inArray(tools.name, names),
    );
    this.#db.update(tools).set({ rule: "allow" }).where(reads).run();
  }

  /** Loads an API description for the owner to look at. Nothing is saved yet. */
  async readApi(source: string) {
    let description = source;
    if (/^https?:\/\/\S+$/.test(source)) {
      const url = new URL(serverAddress(source));
      const local = isLocalHost(url.hostname) && { trustedOrigin: url.origin };
      try {
        const response = await guardedFetch({ ...local, maxBytes: MAX_DESCRIPTION })(url);
        if (!response.ok) throw new Error("Refused");
        description = await response.text();
      } catch {
        throw new ToolboxError("This address could not be loaded.");
      }
    }
    const { title, server, operations } = readOpenApi(description);
    return { title, server: server ?? null, count: operations.length, description };
  }

  async remove(id: string): Promise<void> {
    if (this.#require(id).kind === "builtin") {
      throw new ToolboxError("This is part of RightThere. Turn it off for your bots instead.");
    }
    await this.#toolbox.forget(id);
    this.#db.delete(toolSources).where(eq(toolSources.id, id)).run();
    this.#signIns.forget(id);
  }

  async setKey(id: string, key: string): Promise<void> {
    this.#require(id);
    this.#vault.set(`tool.${id}.key`, key);
    await this.refresh(id);
  }

  async refresh(id: string, signal?: AbortSignal): Promise<void> {
    await this.#toolbox.forget(id);
    try {
      await this.#toolbox.refresh(id, signal);
    } catch (error) {
      signal?.throwIfAborted();
      throw new ToolboxError(
        error instanceof NotStartedError ? error.message : "This server did not list its tools.",
      );
    }
  }

  setBot(sourceId: string, botId: string, on: boolean): void {
    if (on) {
      this.#db.insert(botToolSources).values({ sourceId, botId }).onConflictDoNothing().run();
      return;
    }
    this.#db
      .delete(botToolSources)
      .where(and(eq(botToolSources.sourceId, sourceId), eq(botToolSources.botId, botId)))
      .run();
  }

  startSignIn(id: string, origin: string): Promise<string | undefined> {
    const source = this.#require(id);
    if (source.kind !== "mcp") throw new ToolboxError("This tool needs no sign-in.");
    const scope = isComposio(source) ? COMPOSIO.scope : undefined;
    return this.#signIns.start(id, source.target, origin, scope);
  }

  async finishSignIn(query: URLSearchParams): Promise<void> {
    const id = await this.#signIns.finish(query);
    this.#vault.delete(`tool.${id}.key`);
    await this.refresh(id);
  }

  #require(id: string): SourceRow {
    const row = this.#db.select().from(toolSources).where(eq(toolSources.id, id)).get();
    if (!row) throw new ToolboxError("This tool was removed.");
    return row;
  }
}

function serverAddress(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : undefined;
  const allowed =
    url?.protocol === "https:" || (url?.protocol === "http:" && isLocalHost(url.hostname));
  if (!url || !allowed || url.username || url.password || url.hash) {
    throw new ToolboxError("Use an https address, or http on this computer or your own network.");
  }
  return url.href;
}

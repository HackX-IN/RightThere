import { and, asc, eq } from "drizzle-orm";
import type { Db } from "./db.ts";
import { isLocalHost } from "./guarded-fetch.ts";
import { McpSource, readPrograms } from "./mcp.ts";
import { botToolSources, toolSources, tools } from "./schema.ts";
import type { SignIns } from "./sign-in.ts";
import { NotStartedError, type ToolSource } from "./tool-source.ts";
import { type SourceRow, type Toolbox, ToolboxError } from "./toolbox.ts";
import type { Vault } from "./vault.ts";

/** How the sources in the database are opened. */
export function sourceOpener(vault: Vault, signIns: SignIns, dataDir: string) {
  return async ({ id, kind, target }: SourceRow): Promise<ToolSource> => {
    if (kind === "program") {
      const program = (await readPrograms(dataDir))[target];
      if (!program)
        throw new NotStartedError(`"${target}" is not in the list of allowed programs.`);
      return McpSource.program(program);
    }
    const key = vault.get(`tool.${id}.key`);
    if (key) return McpSource.http({ url: target, headers: { Authorization: `Bearer ${key}` } });
    if (signIns.isSignedIn(id)) return McpSource.http({ url: target, auth: signIns.provider(id) });
    return McpSource.http({ url: target });
  };
}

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
      .map((source) => ({
        ...source,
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
  async programs(): Promise<{ folder: string; names: string[]; problem?: string }> {
    const folder = this.#dataDir;
    try {
      return { folder, names: Object.keys(await readPrograms(folder)) };
    } catch (error) {
      return { folder, names: [], problem: error instanceof Error ? error.message : "Unreadable." };
    }
  }

  async add(input: {
    name: string;
    kind: "mcp" | "program";
    target: string;
    key?: string | undefined;
    client?: { id: string; secret: string } | undefined;
  }): Promise<string> {
    const target = input.kind === "mcp" ? serverAddress(input.target) : input.target;
    if (input.kind === "program" && !(target in (await readPrograms(this.#dataDir)))) {
      throw new ToolboxError("This program is not in the list of allowed programs.");
    }
    const row = this.#db
      .insert(toolSources)
      .values({ name: input.name, kind: input.kind, target })
      .returning()
      .get();
    if (input.key) this.#vault.set(`tool.${row.id}.key`, input.key);
    if (input.client) this.#signIns.saveClient(row.id, input.client.id, input.client.secret);
    return row.id;
  }

  async remove(id: string): Promise<void> {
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
    return this.#signIns.start(id, source.target, origin);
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

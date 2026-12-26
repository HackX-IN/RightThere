import type { ClaudeConnectors } from "@rightthere/llm";
import { and, asc, eq, inArray } from "drizzle-orm";
import { APPS, appOf, type CatalogApp } from "./app-catalog.ts";
import { ClaudeAppSource, lacksPermission } from "./claude-app.ts";
import type { Db } from "./db.ts";
import { guardedFetch, isLocalHost } from "./guarded-fetch.ts";
import { McpSource, readPrograms } from "./mcp.ts";
import { OpenApiSource, readOpenApi } from "./openapi.ts";
import { bots, botToolSources, toolSources, tools } from "./schema.ts";
import type { SignIns } from "./sign-in.ts";
import { NotStartedError, type ToolSource } from "./tool-source.ts";
import { type SourceRow, type Toolbox, ToolboxError } from "./toolbox.ts";
import type { Vault } from "./vault.ts";

export const MAX_DESCRIPTION = 5 * 1024 * 1024;

/** How the sources in the database are opened. */
export function sourceOpener(
  vault: Vault,
  signIns: SignIns,
  dataDir: string,
  builtins: Record<string, ToolSource> = {},
  connectors?: ClaudeConnectors,
) {
  return async ({ id, kind, target, description }: SourceRow): Promise<ToolSource> => {
    if (kind === "builtin") {
      const part = builtins[target];
      if (!part) throw new NotStartedError("This part of RightThere is not available here.");
      return part;
    }
    if (kind === "claude") {
      const app = appOf({ kind, target });
      if (!app || !connectors) throw new NotStartedError("This app is not available here.");
      return new ClaudeAppSource(app, connectors);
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

/** Makes our own tools known. A new one is on for every bot. The gate treats them like all others. */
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
        for (const bot of tx.select({ id: bots.id }).from(bots).all()) {
          tx.insert(botToolSources).values({ botId: bot.id, sourceId: row.id }).run();
        }
        return row.id;
      });
    await toolbox.refresh(id);
  }
}

/** The vault's name for the owner's own Google client. */
const GOOGLE_CLIENT = "google.client";
const CLAUDE_APPS_PAGE = "https://claude.ai/customize/connectors";

export type Connecting =
  | { state: "connected"; id: string }
  /** `tooLittle`: it is connected, but without the permissions that the bots need. */
  | { state: "sign_in"; url: string; tooLittle?: boolean }
  /** There is no signed-in Claude Code here, so the owner needs the longer way. */
  | { state: "unavailable" };

/** What the owner can set up. Bots have no way to reach any of this. */
export class ToolSettings {
  readonly #db: Db;
  readonly #vault: Vault;
  readonly #toolbox: Toolbox;
  readonly #signIns: SignIns;
  readonly #dataDir: string;
  readonly #connectors: ClaudeConnectors | undefined;

  constructor(
    db: Db,
    vault: Vault,
    toolbox: Toolbox,
    signIns: SignIns,
    dataDir: string,
    connectors?: ClaudeConnectors,
  ) {
    this.#db = db;
    this.#vault = vault;
    this.#toolbox = toolbox;
    this.#signIns = signIns;
    this.#dataDir = dataDir;
    this.#connectors = connectors;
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
    kind: SourceRow["kind"];
    target: string;
    description?: string | undefined;
    key?: string | undefined;
    client?: { id: string; secret: string } | undefined;
  }): Promise<string> {
    const target = input.kind === "program" ? input.target : serverAddress(input.target);
    if (input.kind === "openapi") readOpenApi(input.description ?? "");
    if (input.kind === "program" && !Object.hasOwn(await readPrograms(this.#dataDir), target)) {
      throw new ToolboxError("This program is not in the list of allowed programs.");
    }
    // The owner creates one Google client and every Google app and account uses it.
    const google = input.kind === "mcp" && new URL(target).hostname.endsWith(".googleapis.com");
    let client = input.client;
    if (google && !client) {
      const saved = this.#vault.get(GOOGLE_CLIENT);
      if (!saved) throw new ToolboxError("Enter your Google client ID first.");
      client = JSON.parse(saved) as { id: string; secret: string };
    }
    const row = this.#db
      .insert(toolSources)
      .values({ name: input.name, kind: input.kind, target, description: input.description ?? "" })
      .returning()
      .get();
    if (input.key) this.#vault.set(`tool.${row.id}.key`, input.key);
    if (client) this.#signIns.saveClient(row.id, client.id, client.secret);
    if (google && input.client) this.#vault.set(GOOGLE_CLIENT, JSON.stringify(input.client));
    return row.id;
  }

  /**
   * Connects an app of the catalog in one step. Answers with a page when the owner still has to sign
   * in there; asking again afterwards finishes it. A new app is on for every bot, and its tools ask.
   */
  async connect(appId: string, origin: string, signal?: AbortSignal): Promise<Connecting> {
    const app = APPS.find(({ id }) => id === appId);
    if (app?.access === "claude") return this.#connectClaude(app, signal);
    if (app?.access !== "sign-in") throw new ToolboxError("This app needs its own steps.");
    const old = this.#find("mcp", app.address);
    if (old && this.#db.select().from(tools).where(eq(tools.sourceId, old)).get()) {
      return { state: "connected", id: old };
    }
    const id = old ?? this.#addApp(app, "mcp", app.address);
    const url = await this.#signIns.start(id, app.address, origin);
    if (url) return { state: "sign_in", url };
    await this.refresh(id, signal);
    return { state: "connected", id };
  }

  async #connectClaude(app: CatalogApp, signal?: AbortSignal): Promise<Connecting> {
    const connectors = this.#connectors;
    if (!connectors) return { state: "unavailable" };
    // What was connected a moment ago is seen only after a new start.
    await connectors.restart();
    const all = await connectors.list(undefined, signal).catch(() => undefined);
    if (!all) return { state: "unavailable" };
    const listed = all.some(({ name }) => name === app.name)
      ? (await connectors.list(app.name, signal)).find(({ name }) => name === app.name)
      : undefined;
    if (listed?.state !== "connected") return { state: "sign_in", url: CLAUDE_APPS_PAGE };
    const probe = app.tools?.probe ?? "";
    // Looks only whether the service lets us read. The answer is thrown away.
    const tried = await connectors.call(app.name, probe, {}, signal);
    if (lacksPermission(tried)) {
      return { state: "sign_in", url: CLAUDE_APPS_PAGE, tooLittle: true };
    }
    const id = this.#find("claude", app.id) ?? this.#addApp(app, "claude", app.id);
    await this.refresh(id, signal);
    return { state: "connected", id };
  }

  #find(kind: SourceRow["kind"], target: string): string | undefined {
    const where = and(eq(toolSources.kind, kind), eq(toolSources.target, target));
    return this.#db.select().from(toolSources).where(where).get()?.id;
  }

  #addApp(app: CatalogApp, kind: SourceRow["kind"], target: string): string {
    const taken = this.#db.select().from(toolSources).where(eq(toolSources.name, app.id)).get();
    return this.#db.transaction((tx) => {
      const name = taken ? `${app.id}_2` : app.id;
      const { id } = tx.insert(toolSources).values({ name, kind, target }).returning().get();
      for (const bot of tx.select({ id: bots.id }).from(bots).all()) {
        tx.insert(botToolSources).values({ botId: bot.id, sourceId: id }).run();
      }
      return id;
    });
  }

  /**
   * Lets the reading tools of one app run without asking. The owner presses this. Only for apps whose
   * tools we sorted ourselves, and for the official server of an app in the catalog, there only the
   * tools that it says only read. A tool that says nothing about itself keeps asking.
   */
  async allowReading(id: string, signal?: AbortSignal): Promise<void> {
    const source = this.#require(id);
    if (!appOf(source)) throw new ToolboxError("Choose for each tool.");
    let names: string[] | undefined;
    if (source.kind !== "claude") {
      names = await this.#toolbox.readOnly(id, signal);
      if (names.length === 0) {
        throw new ToolboxError("This service does not say which tools only read. Choose for each.");
      }
    }
    const reads = and(
      eq(tools.sourceId, id),
      eq(tools.changes, false),
      eq(tools.rule, "ask"),
      names && inArray(tools.name, names),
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

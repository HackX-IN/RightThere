import { type ClaudeConnectors, ConnectorUnavailableError } from "@rightthere/llm";
import type { CatalogApp } from "./app-catalog.ts";
import { McpSource } from "./mcp.ts";
import { type CallResult, NotStartedError, type ToolInfo, type ToolSource } from "./tool-source.ts";

/** Google says this when the owner left out a permission while connecting. */
const TOO_LITTLE = /insufficient\b.{0,30}\bscope/i;
export const lacksPermission = ({ text, isError }: CallResult) =>
  isError === true && TOO_LITTLE.test(text);

/**
 * An app that the owner connected to their Claude account. The service lists its tools for
 * everybody, and the owner's `claude` program makes the calls. The gate treats them like all others.
 */
export class ClaudeAppSource implements ToolSource {
  readonly #app: CatalogApp;
  readonly #connectors: ClaudeConnectors;
  readonly #open: () => ToolSource;

  constructor(app: CatalogApp, connectors: ClaudeConnectors, open?: () => ToolSource) {
    this.#app = app;
    this.#connectors = connectors;
    this.#open = open ?? (() => McpSource.http({ url: app.address }));
  }

  async list(signal?: AbortSignal): Promise<ToolInfo[]> {
    const { reads = [], changes = [] } = this.#app.tools ?? {};
    const service = this.#open();
    try {
      return (await service.list(signal))
        .filter(({ name }) => reads.includes(name) || changes.includes(name))
        .map((tool) => ({ ...tool, changes: tool.changes || changes.includes(tool.name) }));
    } finally {
      await service.close();
    }
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<CallResult> {
    try {
      const result = await this.#connectors.call(this.#app.name, tool, input, signal);
      if (!lacksPermission(result)) return result;
      return {
        text: `${this.#app.name} did not give Claude enough permission. The owner has to connect it again in RightThere and leave every permission on.`,
        isError: true,
      };
    } catch (error) {
      if (error instanceof ConnectorUnavailableError) throw new NotStartedError(error.message);
      throw error;
    }
  }

  async close(): Promise<void> {}
}

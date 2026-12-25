import { parse as parseYaml } from "yaml";
import { BlockedAddressError, guardedFetch, isLocalHost } from "./guarded-fetch.ts";
import { type CallResult, NotStartedError, type ToolInfo, type ToolSource } from "./tool-source.ts";
import { visibleText } from "./visible.ts";

type Json = Record<string, unknown>;

const METHODS = ["get", "put", "post", "delete", "patch", "head"] as const;
const MAX_OPERATIONS = 200;
const MAX_DEPTH = 12;
/** A type that refers to itself several times would otherwise unfold into millions of parts. */
const MAX_PARTS = 2000;
const MAX_NAME = 128;
const MAX_SCHEMA = 50_000;
const MAX_TEXT = 100_000;
const CALL_TIMEOUT_MS = 60_000;
/** Codes that mean that no connection was made, so the request never left. */
const NOT_SENT = new Set(["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);
/** An API may not ask a bot to set these. The key is ours to send, the rest steers the connection. */
const OWN_HEADERS = /^(authorization|cookie|host|proxy-.*|content-length|transfer-encoding)$/i;

interface Parameter {
  name: string;
  in: "path" | "query" | "header";
}

interface Operation {
  info: ToolInfo;
  method: string;
  path: string;
  parameters: Parameter[];
  hasBody: boolean;
}

type KeyPlace = { in: "header" | "query"; name: string; prefix: string };

export interface ApiDescription {
  title: string;
  /** Where the description says the API is, if it gives a full address. */
  server: string | undefined;
  operations: Operation[];
  keyPlace: KeyPlace;
}

/** Reads an OpenAPI 3 description, as JSON or YAML. Throws a message for the owner. */
export function readOpenApi(text: string): ApiDescription {
  let root: unknown;
  try {
    // A small file can unfold into a huge one through aliases.
    root = parseYaml(text, { maxAliasCount: 100 });
  } catch {
    throw new NotStartedError("This is neither valid JSON nor YAML.");
  }
  if (!isObject(root) || !/^3\./.test(String(root.openapi)) || !isObject(root.paths)) {
    throw new NotStartedError("This is not an OpenAPI 3 description.");
  }
  const document = root;
  const operations = new Map<string, Operation>();
  for (const [path, item] of Object.entries(root.paths)) {
    const shared = resolve(document, item);
    if (!isObject(shared) || !path.startsWith("/")) continue;
    for (const method of METHODS) {
      const operation = resolve(document, shared[method]);
      if (!isObject(operation) || operations.size >= MAX_OPERATIONS) continue;
      const read = readOperation(document, method, path, shared, operation);
      if (read && !operations.has(read.info.name)) operations.set(read.info.name, read);
    }
  }
  if (operations.size === 0) throw new NotStartedError("This description has no usable actions.");
  const info = isObject(root.info) ? root.info : {};
  const [first] = Array.isArray(root.servers) ? root.servers : [];
  const server = isObject(first) && typeof first.url === "string" ? first.url : undefined;
  return {
    title: String(info.title ?? "API"),
    server: server && URL.canParse(server) ? server : undefined,
    operations: [...operations.values()],
    keyPlace: readKeyPlace(document),
  };
}

function readOperation(
  document: Json,
  method: string,
  path: string,
  shared: Json,
  operation: Json,
): Operation | undefined {
  const properties: Json = {};
  const budget = { left: MAX_PARTS };
  const required: string[] = [];
  const parameters: Parameter[] = [];
  const all = [shared.parameters, operation.parameters].flatMap((list) =>
    Array.isArray(list) ? list.map((entry) => resolve(document, entry)) : [],
  );
  for (const parameter of all) {
    if (!isObject(parameter) || typeof parameter.name !== "string") continue;
    const { name, in: place } = parameter;
    if (place !== "path" && place !== "query" && place !== "header") continue;
    if (place === "header" && OWN_HEADERS.test(name)) continue;
    const schema = plain(document, parameter.schema ?? {}, budget) as Json;
    properties[name] = {
      ...schema,
      ...(typeof parameter.description === "string" && { description: parameter.description }),
    };
    if ((parameter.required === true || place === "path") && !required.includes(name)) {
      required.push(name);
    }
    if (!parameters.some((known) => known.name === name)) parameters.push({ name, in: place });
  }
  const body = resolve(document, operation.requestBody);
  let hasBody = false;
  if (isObject(body)) {
    const content = isObject(body.content) ? body.content : {};
    const json = content["application/json"];
    if (!isObject(json)) {
      // Other kinds of content, such as files, cannot be sent yet.
      if (body.required === true) return undefined;
    } else if (!("body" in properties)) {
      hasBody = true;
      const schema = plain(document, json.schema ?? {}, budget);
      // The service itself checks a body that is too large to describe.
      properties.body = JSON.stringify(schema).length > MAX_SCHEMA ? {} : schema;
      if (body.required === true) required.push("body");
    }
  }
  if (JSON.stringify(properties).length > 2 * MAX_SCHEMA) return undefined;
  const fallback = `${method}_${path.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
  const { operationId } = operation;
  // The owner decides by the name, so it cannot hold signs that hide or rearrange it.
  const named =
    typeof operationId === "string" &&
    operationId.length > 0 &&
    operationId.length <= MAX_NAME &&
    !/[\n\t]/.test(operationId) &&
    visibleText(operationId) === operationId;
  const text = [operation.summary, operation.description]
    .filter((part) => typeof part === "string")
    .join("\n");
  return {
    method: method.toUpperCase(),
    path,
    parameters,
    hasBody,
    info: {
      name: named ? operationId : fallback.slice(0, MAX_NAME),
      description: `${text}\n${method.toUpperCase()} ${path}`.trim().slice(0, 4000),
      inputSchema: { type: "object", properties, required, additionalProperties: false },
      changes: method !== "get" && method !== "head",
    },
  };
}

function readKeyPlace(document: Json): KeyPlace {
  const components = isObject(document.components) ? document.components : {};
  const schemes = isObject(components.securitySchemes) ? components.securitySchemes : {};
  for (const entry of Object.values(schemes)) {
    const scheme = resolve(document, entry);
    if (!isObject(scheme)) continue;
    const { type, in: place, name } = scheme;
    if (type === "http" && scheme.scheme === "bearer") break;
    if (
      type === "apiKey" &&
      typeof name === "string" &&
      (place === "header" || place === "query")
    ) {
      return { in: place, name, prefix: "" };
    }
  }
  return { in: "header", name: "Authorization", prefix: "Bearer " };
}

/** Follows references inside the document. Others are never fetched. */
function resolve(document: Json, value: unknown, depth = 0): unknown {
  if (!isObject(value) || typeof value.$ref !== "string") return value;
  if (!value.$ref.startsWith("#/") || depth > MAX_DEPTH) return undefined;
  let target: unknown = document;
  for (const part of value.$ref.slice(2).split("/")) {
    const key = decoded(part).replaceAll("~1", "/").replaceAll("~0", "~");
    target = isObject(target) && Object.hasOwn(target, key) ? target[key] : undefined;
  }
  return resolve(document, target, depth + 1);
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

const KEPT = new Set(
  "type enum const default description minimum maximum minLength maxLength minItems maxItems required items properties additionalProperties oneOf anyOf allOf".split(
    " ",
  ),
);

/** A schema without references and without what only OpenAPI knows. Deep nesting becomes "anything". */
function plain(document: Json, value: unknown, budget: { left: number }, depth = 0): unknown {
  const schema = resolve(document, value);
  if (!isObject(schema) || depth > MAX_DEPTH || budget.left-- <= 0)
    return typeof schema === "boolean" ? schema : {};
  const next = (inner: unknown) => plain(document, inner, budget, depth + 1);
  const result: Json = {};
  for (const [key, inner] of Object.entries(schema)) {
    if (!KEPT.has(key)) continue;
    if (key === "properties" && isObject(inner)) {
      result[key] = Object.fromEntries(Object.entries(inner).map(([k, v]) => [k, next(v)]));
    } else if (key === "items" || (key === "additionalProperties" && isObject(inner))) {
      result[key] = next(inner);
    } else if (key === "oneOf" || key === "anyOf" || key === "allOf") {
      result[key] = Array.isArray(inner) ? inner.map(next) : [];
    } else {
      result[key] = inner;
    }
  }
  return schema.nullable === true ? { anyOf: [result, { type: "null" }] } : result;
}

/** Calls an API that the owner imported. The address was fixed by the owner, not the description. */
export class OpenApiSource implements ToolSource {
  readonly #api: ApiDescription;
  readonly #base: URL;
  readonly #key: string | undefined;

  constructor(api: ApiDescription, base: string, key: string | undefined) {
    this.#api = api;
    this.#base = new URL(base);
    this.#key = key;
  }

  async list(): Promise<ToolInfo[]> {
    return this.#api.operations.map(({ info }) => info);
  }

  async call(tool: string, input: Json, signal?: AbortSignal): Promise<CallResult> {
    const operation = this.#api.operations.find(({ info }) => info.name === tool);
    if (!operation) throw new NotStartedError("This API no longer has this action.");
    const headers = new Headers({ accept: "application/json, text/*;q=0.8" });
    let url: URL;
    try {
      url = this.#address(operation, input, headers);
      if (this.#key) {
        const { in: place, name, prefix } = this.#api.keyPlace;
        if (place === "header") headers.set(name, prefix + this.#key);
        else url.searchParams.set(name, this.#key);
      }
    } catch (error) {
      if (error instanceof NotStartedError) throw error;
      // The original names the value, which can be the key.
      throw new NotStartedError("A header of this action has signs that cannot be sent.");
    }
    const body = operation.hasBody && input.body !== undefined && JSON.stringify(input.body);
    if (body) headers.set("content-type", "application/json");
    const local = isLocalHost(url.hostname) && { trustedOrigin: url.origin };
    const send = guardedFetch({ ...local, timeoutMs: CALL_TIMEOUT_MS });
    try {
      const response = await send(url, {
        method: operation.method,
        headers: Object.fromEntries(headers),
        ...(body && { body }),
        ...(signal && { signal }),
      });
      const text = (await response.text()).slice(0, MAX_TEXT);
      return {
        text: `Status ${response.status}\n${text}`.trim(),
        isError: !response.ok,
      };
    } catch (error) {
      if (wasNotSent(error)) throw new NotStartedError("This API could not be reached.");
      throw error;
    }
  }

  async close(): Promise<void> {}

  #address({ path, parameters }: Operation, input: Json, headers: Headers): URL {
    const query = new URLSearchParams();
    let filled = path;
    for (const { name, in: place } of parameters) {
      const value = input[name];
      if (value === undefined || value === null) continue;
      const text = typeof value === "object" ? undefined : String(value);
      if (place === "path") {
        // Dots would climb out of the path that the owner saw.
        if (!text || /^\.{1,2}$/.test(text)) throw new NotStartedError(`"${name}" is not valid.`);
        filled = filled.replaceAll(`{${name}}`, encodeURIComponent(text));
      } else if (place === "header") {
        if (/[\r\n]/.test(text ?? "")) throw new NotStartedError(`"${name}" is not valid.`);
        headers.set(name, text ?? JSON.stringify(value));
      } else if (Array.isArray(value)) {
        for (const one of value) query.append(name, String(one));
      } else {
        query.append(name, text ?? JSON.stringify(value));
      }
    }
    const url = new URL(this.#base);
    url.pathname = url.pathname.replace(/\/$/, "") + filled;
    url.search = query.toString();
    return url;
  }
}

function wasNotSent(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof BlockedAddressError) return true;
    if ("code" in cause && NOT_SENT.has(String(cause.code))) return true;
  }
  return false;
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

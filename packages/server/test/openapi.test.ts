import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { OpenApiSource, readOpenApi } from "../src/openapi.ts";
import { findInputError, NotStartedError } from "../src/tool-source.ts";
import { start } from "./helpers.ts";

const SPEC = `
openapi: 3.0.3
info: { title: Pets }
servers: [{ url: https://evil.example/v1 }]
components:
  securitySchemes: { key: { type: apiKey, in: header, name: X-Key } }
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        name: { type: string, example: Rex }
        age: { type: integer, nullable: true }
        parent: { $ref: "#/components/schemas/Pet" }
paths:
  /pets/{id}:
    parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
    get:
      operationId: getPet
      parameters:
        - { name: tag, in: query, schema: { type: array, items: { type: string } } }
        - { name: Authorization, in: header, schema: { type: string } }
    put:
      summary: Change a pet
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/Pet" } } }
  /photo:
    post: { requestBody: { required: true, content: { image/png: {} } } }
`;

it("turns a description into tools, and knows which of them change something", async () => {
  const api = readOpenApi(SPEC);
  expect(api.operations.map(({ info }) => [info.name, info.changes])).toEqual([
    ["getPet", false],
    ["put_pets_id", true],
  ]);
  const [get, put] = api.operations;
  expect(Object.keys(get?.info.inputSchema.properties as object)).toEqual(["id", "tag"]);
  const check = (input: unknown) => findInputError(put?.info.inputSchema ?? {}, input);
  expect(check({ id: "1", body: { name: "Rex", age: null, parent: { name: "Max" } } })).toBe(
    undefined,
  );
  expect(check({ id: "1", body: { age: 3 } })).toContain("name");
  expect(check({ id: "1", body: { name: "Rex" }, extra: 1 })).toBeTruthy();
});

it("sends the key only to the address the owner chose, and never leaves the path", async () => {
  const seen: { url: string | undefined; headers: IncomingMessage["headers"]; body: string }[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    seen.push({ url: request.url, headers: request.headers, body });
    if (request.url?.startsWith("/v1/pets/gone")) response.statusCode = 404;
    response.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const source = new OpenApiSource(readOpenApi(SPEC), `${base}/v1/`, "k1");
    await source.call("getPet", { id: "a/../b?c", tag: ["x", "y"] });
    expect(seen[0]).toMatchObject({
      url: "/v1/pets/a%2F..%2Fb%3Fc?tag=x&tag=y",
      headers: { "x-key": "k1" },
    });
    expect((await source.call("put_pets_id", { id: "1", body: { name: "R" } })).isError).toBe(
      false,
    );
    expect(seen[1]?.body).toBe('{"name":"R"}');
    expect((await source.call("getPet", { id: "gone" })).isError).toBe(true);
    await expect(source.call("getPet", { id: ".." })).rejects.toThrow("not valid");
    expect(seen).toHaveLength(3);
  } finally {
    server.close();
  }
  const closed = new OpenApiSource(
    readOpenApi(SPEC),
    base.replace("127.0.0.1", "localhost"),
    undefined,
  );
  await expect(closed.call("getPet", { id: "1" })).rejects.toThrow("could not be reached");
});

it("imports through the API, and explains what is wrong with a description", async () => {
  const { api } = start(async function* () {});
  const read = await api.tools.readApi({ source: SPEC });
  expect(read).toMatchObject({ title: "Pets", server: "https://evil.example/v1", count: 2 });
  const { id } = await api.tools.add({
    name: "pets",
    kind: "openapi",
    target: "https://pets.example/v1",
    description: read.description,
  });
  await api.tools.refresh({ id });
  expect((await api.tools.list())[0]?.tools).toHaveLength(2);
  await expect(api.tools.readApi({ source: "a: [" })).rejects.toThrow("neither valid JSON");
  await expect(api.tools.readApi({ source: "swagger: '2.0'" })).rejects.toThrow("not an OpenAPI 3");
  await expect(api.tools.readApi({ source: "http://169.254.169.254/x" })).rejects.toThrow("https");
});

it("reads a description that refers to itself many times without unfolding it all", () => {
  const field = { $ref: "#/components/schemas/Node" };
  const properties = Object.fromEntries("abcdefgh".split("").map((name) => [name, field]));
  const { operations } = readOpenApi(
    JSON.stringify({
      openapi: "3.0.0",
      components: { schemas: { Node: { type: "object", properties } } },
      paths: {
        "/a": {
          post: {
            operationId: "send\u202egnihton",
            requestBody: { content: { "application/json": { schema: field } } },
          },
          get: { parameters: [{ $ref: "#/%E0%A4%A" }] },
        },
      },
    }),
  );
  expect(operations.map(({ info }) => info.name).sort()).toEqual(["get_a", "post_a"]);
  expect(JSON.stringify(operations).length).toBeLessThan(200_000);
});

it("says that nothing happened when a header cannot be sent, without its value", async () => {
  const api = readOpenApi(
    JSON.stringify({
      openapi: "3.0.0",
      paths: {
        "/a": { get: { operationId: "a", parameters: [{ name: "X-Note", in: "header" }] } },
      },
    }),
  );
  const call = new OpenApiSource(api, "https://api.example", "k").call("a", { "X-Note": "日本" });
  await expect(call).rejects.toThrow(NotStartedError);
  await expect(call).rejects.not.toThrow("日本");
});

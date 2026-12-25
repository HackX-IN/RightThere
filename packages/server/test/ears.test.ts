import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Ears } from "../src/ears.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rightthere-ears-"));
  mkdirSync(dir, { recursive: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

const SIZES = {
  "tokens.txt": 93_939,
  "joiner.int8.onnx": 6_355_277,
  "decoder.int8.onnx": 11_845_274,
  "encoder.int8.onnx": 653_312_901,
};

it("counts a speech model that was cut short as missing, and fetches only that file again", async () => {
  for (const [name, size] of Object.entries(SIZES)) {
    writeFileSync(join(dir, name), "");
    truncateSync(join(dir, name), size);
  }
  const ears = new Ears(dir);
  expect(ears.ready()).toBe(true);

  truncateSync(join(dir, "decoder.int8.onnx"), 1000);
  expect(ears.ready()).toBe(false);
  await expect(ears.transcribe(new Float32Array(1))).rejects.toThrow(/not installed/);

  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url.split("/").at(-1) ?? "");
    return new Response(null, { status: 503 });
  });
  await ears.download();
  expect(asked).toEqual(["decoder.int8.onnx"]);
  expect(ears.state()).toMatchObject({ ready: false, loading: false });
  expect(ears.state().problem).toMatch(/did not finish/);
});

import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { believed, Ears, isIndian } from "../src/ears.ts";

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
  "encoder.int8.onnx": 131_113_202,
  "decoder.int8.onnx": 3_955_863,
  "joiner.int8.onnx": 1_411_403,
  "tokens.txt": 9953,
  "model.int8.onnx": 103_729_802,
  "indic-tokens.txt": 504_662,
};

it("believes the Indian model only when it wrote an Indian script", () => {
  expect(isIndian("नमस्ते आज की बैठक")).toBe(true);
  expect(isIndian("வணக்கம்")).toBe(true);
  // Hindi, as the model wrote it down once.
  expect(isIndian("کل صبح مجھے یاد دلانا کی دودھ لانا ہے")).toBe(true);
  for (const text of ["", "ド", "call ravi D policy", "。"]) expect(isIndian(text)).toBe(false);
});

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

it("believes the English model when it is sure, and the Indian one otherwise", () => {
  const wrote = (text: string, ...ys_log_probs: number[]) => ({ text, ys_log_probs });
  const english = "What is the capital of India?";
  expect(believed(wrote(english, -0.05, -0.1), wrote("وتزذكابي التف اننديا"))).toBe(english);
  expect(believed(wrote("Barat Kirajdanika.", -0.3, -0.6), wrote("भारत की राजधानी"))).toBe(
    "भारत की राजधानी",
  );
  expect(believed(wrote("Ruko.", -0.05), wrote("रुको"))).toBe("रुको");
  expect(believed(wrote(""), wrote("stap."))).toBe("stap.");
  expect(believed(wrote(""), wrote("。"))).toBe("");
});

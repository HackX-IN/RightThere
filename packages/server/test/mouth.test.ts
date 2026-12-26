import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelFiles } from "../src/model-files.ts";
import { Mouth } from "../src/mouth.ts";
import { pronounce } from "../src/pronounce.ts";

const dirs: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "rt-voice-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("words for the local voice", () => {
  it("says numbers, money and times, which the list does not hold", () => {
    expect(pronounce("The total is $1,200.")).toBe(
      "The total is one thousand two hundred dollars.",
    );
    expect(pronounce("$1,200, and")).toBe("one thousand two hundred dollars, and");
    expect(pronounce("Meet at 3:05 & 2.5%")).toBe(
      "Meet at three oh five and two point five percent",
    );
  });

  it("says work as people say it, not as it is typed", () => {
    const said = pronounce;
    expect(said("v2.3.1 on 26/12/2026")).toBe(
      "version two point three point one on twenty six December two thousand twenty six",
    );
    expect(said("$1.2M, 3x in 450ms, 2GB")).toBe(
      "one point two million dollars, three times in four hundred and fifty milliseconds, two gigabytes",
    );
    expect(said("The 1st and 22nd, 9-10%, #128")).toBe(
      "The first and twenty second, nine to ten percent, number one hundred and twenty eight",
    );
    expect(said("Mail a.b@example.com about getUserById in /users/profile, e.g. now.")).toBe(
      "Mail a dot b at example dot com about get User By Id in slash users slash profile, for example now.",
    );
    // Not a date in either order, and a phone number is not a range.
    expect(said("40/40/2026")).toContain("/");
    expect(said("98765-43210")).not.toContain(" to ");
  });
});

describe("downloading a model", () => {
  const content = Buffer.from("model");
  const file = (sha256: string) => ({
    name: "a.bin",
    size: content.length,
    sha256,
    url: "https://models.test/a.bin",
  });

  it("keeps the file only when it is the expected one", async () => {
    vi.stubGlobal("fetch", async () => new Response(content));
    const good = new ModelFiles(
      folder(),
      [file(createHash("sha256").update(content).digest("hex"))],
      () => {},
    );
    await good.download();
    expect(good.state()).toMatchObject({ ready: true, problem: "" });
    const bad = new ModelFiles(folder(), [file("0".repeat(64))], () => {});
    await bad.download();
    expect(bad.state()).toMatchObject({ ready: false });
    expect(bad.state().problem).not.toBe("");
  });
});

describe("the voice on this computer", () => {
  const sizes = {
    "duration_predictor.int8.onnx": 3_700_147,
    "text_encoder.int8.onnx": 36_416_150,
    "vector_estimator.int8.onnx": 78_400_833,
    "vocoder.int8.onnx": 25_991_073,
    "tts.json": 8253,
    "unicode_indexer.bin": 262_144,
    "voice.bin": 517_168,
  };
  const installed = () => {
    const dir = folder();
    for (const [name, size] of Object.entries(sizes)) {
      writeFileSync(join(dir, name), "");
      truncateSync(join(dir, name), size);
    }
    return dir;
  };

  it("speaks English with numbers as words, Hindi as written, and refuses Tamil", async () => {
    const asked: { text: string; generationConfig: object }[] = [];
    let loads = 0;
    const mouth = new Mouth(installed(), undefined, async () => {
      loads++;
      return {
        generateAsync: async (request) => {
          asked.push(request);
          return { samples: new Float32Array([0, 2, -2]), sampleRate: 44_100 };
        },
      };
    });
    const sound = await mouth.speak("male-1", "Pay $450, Inamul.");
    expect(sound.rate).toBe(44_100);
    expect([sound.pcm.readInt16LE(2), sound.pcm.readInt16LE(4)]).toEqual([32_767, -32_767]);
    await mouth.speak("ljspeech", "नमस्ते 5 बजे");
    expect(asked).toMatchObject([
      {
        text: "Pay four hundred and fifty dollars, Inamul.",
        generationConfig: { sid: 8, extra: { lang: "en" } },
      },
      { text: "नमस्ते 5 बजे", generationConfig: { sid: 1, extra: { lang: "hi" } } },
    ]);
    await expect(mouth.speak("male-1", "வணக்கம்")).rejects.toThrow("Tamil");
    expect(loads).toBe(1);
  });

  it("says so when it is not installed", async () => {
    await expect(new Mouth(folder()).speak("", "Hello")).rejects.toThrow("not installed");
  });
});

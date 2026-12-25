import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelFiles } from "../src/model-files.ts";
import { type Engine, Mouth } from "../src/mouth.ts";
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
  const knows = (word: string) =>
    /^(the|total|is|dollars|percent|and|at|jose|meet|oh|o'clock)$/.test(word) ||
    /^(zero|one|two|three|five|twenty|thirty|hundred|thousand|point|five)$/.test(word);

  it("says numbers, money and times, which the list does not hold", () => {
    expect(pronounce("The total is $1,200.", knows)).toBe(
      "The total is one thousand two hundred dollars.",
    );
    expect(pronounce("$1,200, and", knows)).toBe("one thousand two hundred dollars, and");
    expect(pronounce("Meet at 3:05 & 2.5%", knows)).toBe(
      "Meet at three oh five and two point five percent",
    );
  });

  it("spells a word it does not know, so that no name is left out", () => {
    expect(pronounce("José and Zorvyn", knows)).toBe("Jose and Z o r v y n");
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
  function installed(engine: Engine) {
    const dir = folder();
    const loaded: string[] = [];
    const mouth = new Mouth(
      dir,
      () => {},
      async (_, voice) => {
        loaded.push(voice);
        return engine;
      },
    );
    vi.spyOn(mouth, "ready").mockReturnValue(true);
    writeFileSync(join(dir, "lexicon-en-us.txt"), "hello || h @\nthere || D E r\nbo kay || x\n");
    return { mouth, loaded };
  }

  it("turns what the engine gives into sound, and picks its own voice for a strange name", async () => {
    const said: string[] = [];
    const { mouth, loaded } = installed({
      generateAsync: async ({ text }) => {
        said.push(text);
        return { samples: Float32Array.from([0, 1, -2]), sampleRate: 22_050 };
      },
    });
    const sound = await mouth.speak("Microsoft David", "Hello there Bo");
    expect(sound.rate).toBe(22_050);
    expect([0, 2, 4].map((at) => sound.pcm.readInt16LE(at))).toEqual([0, 32_767, -32_767]);
    expect(said).toEqual(["Hello there B o"]);
    await mouth.speak("norman", "Hello");
    expect(loaded).toEqual(["ljspeech", "norman"]);
  });

  it("says so when the engine cannot start", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { mouth } = installed({ generateAsync: () => Promise.reject(new Error("no")) });
    await expect(mouth.speak("", "Hello")).rejects.toThrow("could not start");
  });

  it("refuses before it is installed", async () => {
    await expect(new Mouth(folder()).speak("", "Hello")).rejects.toThrow("not installed");
  });
});

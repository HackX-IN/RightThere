// Measures local speech on this PC: speaks a sentence, then writes down what it said.
// Models are downloaded by hand, with the owner's permission, into local-speech/models.
import { existsSync } from "node:fs";
import { join } from "node:path";
import sherpa from "sherpa-onnx-node";

const MODELS = join(import.meta.dirname, "models");
const VOICE = join(MODELS, "kokoro-int8-en-v0_19");
const EARS = join(MODELS, "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8");
const THREADS = 4;
// sherpa-onnx 2 no longer turns English into phonemes itself, so they are written out here.
const SENTENCES = [
  ["Hello, this is a warm up.", "həlˈoʊ, ðɪs ɪz ɐ wˈɔːɹm ˈʌp."],
  ["Sure, I can do that.", "ʃˈʊɹ, aɪ kæn dˈuː ðˈæt."],
  [
    "Your next meeting starts at three, and Sam has asked for the budget numbers before then.",
    "jʊɹ nˈɛkst mˈiːɾɪŋ stˈɑːɹts æt θɹˈiː, ænd sˈæm hɐz ˈæskt fɔːɹ ðə bˈʌdʒɪt nˈʌmbɚz bᵻfˌoːɹ ðˈɛn.",
  ],
] as const;

for (const folder of [VOICE, EARS]) {
  if (!existsSync(join(folder, "tokens.txt"))) {
    console.error(`Missing model: ${folder}`);
    process.exit(1);
  }
}

const tts = new sherpa.OfflineTts({
  model: {
    kokoro: {
      model: join(VOICE, "model.int8.onnx"),
      voices: join(VOICE, "voices.bin"),
      tokens: join(VOICE, "tokens.txt"),
    },
    numThreads: THREADS,
    provider: "cpu",
  },
  maxNumSentences: 1,
});
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: join(EARS, "encoder.int8.onnx"),
      decoder: join(EARS, "decoder.int8.onnx"),
      joiner: join(EARS, "joiner.int8.onnx"),
    },
    tokens: join(EARS, "tokens.txt"),
    modelType: "nemo_transducer",
    numThreads: THREADS,
    provider: "cpu",
  },
});

// Speed is time spent divided by audio length: below 1 is faster than real time.
for (const [i, [text, phonemes]] of SENTENCES.entries()) {
  const started = performance.now();
  const audio = await tts.generateAsync({
    text,
    generationConfig: {
      sid: 0,
      speed: 1,
      phonemeCodepoints: [Array.from(phonemes, (symbol) => symbol.codePointAt(0) ?? 0)],
    },
  });
  const spoken = performance.now();
  const stream = recognizer.createStream();
  stream.acceptWaveform(audio);
  recognizer.decode(stream);
  const heard = recognizer.getResult(stream).text.trim();
  const done = performance.now();
  if (i === 0) continue;

  const length = (audio.samples.length / audio.sampleRate) * 1000;
  console.log(`said:  ${text}\nheard: ${heard}`);
  console.log(
    `speak ${Math.round(spoken - started)} ms (${((spoken - started) / length).toFixed(2)}x), ` +
      `listen ${Math.round(done - spoken)} ms (${((done - spoken) / length).toFixed(2)}x), ` +
      `audio ${Math.round(length)} ms`,
  );
}

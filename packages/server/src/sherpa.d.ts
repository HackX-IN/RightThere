// The parts of sherpa-onnx-node 2.0.4 used here and in the spikes. It has no type declarations.
declare module "sherpa-onnx-node" {
  interface Audio {
    samples: Float32Array;
    sampleRate: number;
  }
  class OfflineTts {
    constructor(config: object);
    static createAsync(config: object): Promise<OfflineTts>;
    generateAsync(request: {
      text: string;
      enableExternalBuffer?: boolean;
      generationConfig: object;
    }): Promise<Audio>;
  }
  class OfflineRecognizer {
    constructor(config: object);
    static createAsync(config: object): Promise<OfflineRecognizer>;
    createStream(): { acceptWaveform(audio: Audio): void };
    decode(stream: object): void;
    decodeAsync(stream: object): Promise<{ text: string }>;
    getResult(stream: object): { text: string };
  }
  const sherpa: {
    OfflineTts: typeof OfflineTts;
    OfflineRecognizer: typeof OfflineRecognizer;
  };
  export default sherpa;
}

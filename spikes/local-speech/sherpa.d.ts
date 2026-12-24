// The parts of sherpa-onnx-node 2.0.4 used here. The package has no type declarations.
declare module "sherpa-onnx-node" {
  interface Audio {
    samples: Float32Array;
    sampleRate: number;
  }
  class OfflineTts {
    constructor(config: object);
    generateAsync(request: {
      text: string;
      sid: number;
      speed: number;
      onProgress?: (info: { samples: Float32Array; progress: number }) => boolean;
    }): Promise<Audio>;
  }
  class OfflineRecognizer {
    constructor(config: object);
    createStream(): { acceptWaveform(audio: Audio): void };
    decode(stream: object): void;
    getResult(stream: object): { text: string };
  }
  const sherpa: {
    OfflineTts: typeof OfflineTts;
    OfflineRecognizer: typeof OfflineRecognizer;
  };
  export default sherpa;
}

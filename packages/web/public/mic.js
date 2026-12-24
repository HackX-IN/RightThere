// Runs in the audio thread: sends the microphone's sound on in pieces of a tenth of a second.
const SIZE = 1600;
registerProcessor(
  "mic",
  class extends AudioWorkletProcessor {
    piece = new Float32Array(SIZE);
    filled = 0;
    process([input]) {
      const samples = input?.[0];
      if (samples) {
        for (const sample of samples) {
          this.piece[this.filled++] = sample;
          if (this.filled === SIZE) {
            this.port.postMessage(this.piece);
            this.piece = new Float32Array(SIZE);
            this.filled = 0;
          }
        }
      }
      return true;
    }
  },
);

export interface Line {
  id: number;
  who: "you" | "bot";
  text: string;
  at: number;
}

export type Phase = "connecting" | "listening" | "thinking" | "speaking" | "ended";

export interface CallState {
  phase: Phase;
  bot: { id: string; name: string; avatar: string } | null;
  lines: Line[];
  muted: boolean;
  /** 0 to 1, how loud the owner is. */
  level: number;
  notice: string;
  approval: boolean;
  startedAt: number;
}

const START: CallState = {
  phase: "connecting",
  bot: null,
  lines: [],
  muted: false,
  level: 0,
  notice: "",
  approval: false,
  startedAt: 0,
};

const CLOSED: Record<number, string> = {
  4401: "The call link is no longer valid. Start the call again.",
  4404: "This bot cannot take calls yet. Set up its hearing in Settings, Voice.",
  4408: "The call reached its longest length.",
  4409: "The call went on in another window.",
};

/** One voice call: sends the microphone, plays the bot, and stops playing when the owner talks. */
export class CallClient {
  #state = START;
  readonly #listeners = new Set<() => void>();
  readonly #hello: () => Promise<object>;
  #socket: WebSocket | undefined;
  #stream: MediaStream | undefined;
  #input: AudioContext | undefined;
  #output: AudioContext | undefined;
  #playing = new Set<AudioBufferSourceNode>();
  #playUntil = 0;
  /** Sentences for the system's voice that have not ended yet. */
  #spoken = 0;
  #voiceName = "";
  #next: { text: string; rate: number } | undefined;
  #finished = false;
  #held = false;

  constructor(hello: () => Promise<object>) {
    this.#hello = hello;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly state = () => this.#state;

  async start(): Promise<void> {
    try {
      this.#stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      return this.#end("RightThere may not use the microphone. Allow it, then call again.");
    }
    try {
      this.#output = new AudioContext();
      this.#input = new AudioContext({ sampleRate: 16_000 });
      await this.#input.audioWorklet.addModule("/mic.js");
      if (this.#state.phase === "ended") return this.#release();
      const hello = await this.#hello();
      const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/call`);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => socket.send(JSON.stringify(hello));
      socket.onmessage = ({ data }) => this.#receive(data);
      socket.onclose = ({ code }) => this.#end(CLOSED[code] ?? "The connection was lost.");
      this.#socket = socket;
      if (this.#state.phase === ("ended" as Phase)) return socket.close();
      const mic = new AudioWorkletNode(this.#input, "mic");
      mic.port.onmessage = ({ data }) => this.#heard(data);
      this.#input.createMediaStreamSource(this.#stream).connect(mic);
    } catch (error) {
      this.#end(
        error instanceof Error && error.message ? error.message : "The call did not start.",
      );
    }
  }

  hangUp(): void {
    this.#end("");
  }

  mute(muted: boolean): void {
    for (const track of this.#stream?.getAudioTracks() ?? []) track.enabled = !muted;
    this.#set({ muted, level: 0 });
  }

  /** Cuts off what the bot is saying. */
  interrupt(): void {
    this.#drop();
    this.#set({ phase: "listening" });
  }

  #heard(samples: Float32Array): void {
    if (this.#socket?.readyState !== WebSocket.OPEN || !this.#state.bot) return;
    // Echo cancelling does not know the system's voice, so the microphone listens less closely.
    const gain = this.#spoken > 0 && !this.#held ? 0.35 : 1;
    const bytes = new Int16Array(samples.length);
    let sum = 0;
    for (const [index, sample] of samples.entries()) {
      sum += sample * sample;
      bytes[index] = Math.max(-1, Math.min(1, sample * gain)) * 32_767;
    }
    this.#socket.send(bytes);
    const level = this.#state.muted ? 0 : Math.min(1, Math.sqrt(sum / samples.length) * 9);
    if (Math.abs(level - this.#state.level) > 0.04) this.#set({ level });
  }

  #receive(data: unknown): void {
    if (data instanceof ArrayBuffer) {
      if (this.#next) this.#play(data, this.#next.rate);
      this.#next = undefined;
      return;
    }
    const message = JSON.parse(String(data));
    switch (message.type) {
      case "ready": {
        const { botId: id, name, avatar, voice } = message;
        this.#voiceName = voice;
        this.#set({ bot: { id, name, avatar }, phase: "listening", startedAt: Date.now() });
        break;
      }
      case "hold":
        this.#hold(true);
        break;
      case "go":
        this.#hold(false);
        break;
      case "drop":
        this.#drop();
        break;
      case "heard":
        this.#line("you", message.text);
        this.#set({ notice: "", approval: false });
        break;
      case "thinking":
        this.#finished = false;
        this.#set({ phase: "thinking" });
        break;
      case "say":
        this.#line("bot", message.text);
        this.#set({ phase: "speaking" });
        if (message.rate) this.#next = { text: message.text, rate: message.rate };
        else this.#speak(message.text);
        break;
      case "listening":
        this.#finished = true;
        this.#quiet();
        break;
      case "approval":
        this.#set({ approval: true });
        break;
      case "notice":
        this.#set({ notice: message.text });
        break;
    }
  }

  #play(data: ArrayBuffer, rate: number): void {
    const output = this.#output;
    const values = new Int16Array(data);
    if (!output || values.length === 0) return;
    const buffer = output.createBuffer(1, values.length, rate);
    const samples = buffer.getChannelData(0);
    for (const [index, value] of values.entries()) samples[index] = value / 32_768;
    const source = output.createBufferSource();
    source.buffer = buffer;
    source.connect(output.destination);
    this.#playUntil = Math.max(this.#playUntil, output.currentTime);
    source.start(this.#playUntil);
    this.#playUntil += buffer.duration;
    this.#playing.add(source);
    source.onended = () => {
      this.#playing.delete(source);
      this.#quiet();
    };
  }

  #speak(text: string): void {
    const words = new SpeechSynthesisUtterance(text);
    const voice = speechSynthesis.getVoices().find(({ name }) => name === this.#voiceName);
    if (voice) {
      words.voice = voice;
      words.lang = voice.lang;
    }
    this.#spoken++;
    const done = () => {
      this.#spoken = Math.max(0, this.#spoken - 1);
      this.#quiet();
    };
    words.onend = done;
    words.onerror = done;
    speechSynthesis.speak(words);
  }

  #hold(on: boolean): void {
    this.#held = on;
    if (on) {
      this.#output?.suspend().catch(() => {});
      speechSynthesis.pause();
    } else {
      // Hanging up in the meantime closes the output, which is no problem.
      this.#output?.resume().catch(() => {});
      speechSynthesis.resume();
    }
  }

  #drop(): void {
    for (const source of this.#playing) {
      source.onended = null;
      source.stop();
    }
    this.#playing.clear();
    this.#playUntil = 0;
    this.#next = undefined;
    speechSynthesis.cancel();
    this.#spoken = 0;
    this.#hold(false);
  }

  /** Back to listening, once everything has been said. */
  #quiet(): void {
    if (!this.#finished || this.#playing.size > 0 || this.#spoken > 0) return;
    if (this.#state.phase !== "ended") this.#set({ phase: "listening" });
  }

  #line(who: Line["who"], text: string): void {
    const { lines } = this.#state;
    const last = lines.at(-1);
    // The sentences of one reply belong together.
    if (last && last.who === "bot" && who === "bot") {
      const joined = { ...last, text: `${last.text} ${text}` };
      this.#set({ lines: [...lines.slice(0, -1), joined] });
    } else {
      this.#set({ lines: [...lines, { id: lines.length, who, text, at: Date.now() }] });
    }
  }

  #end(notice: string): void {
    if (this.#state.phase === "ended") return;
    this.#set({ phase: "ended", notice, level: 0 });
    this.#drop();
    this.#release();
  }

  #release(): void {
    for (const track of this.#stream?.getTracks() ?? []) track.stop();
    this.#socket?.close();
    void this.#input?.close().catch(() => {});
    void this.#output?.close().catch(() => {});
  }

  #set(change: Partial<CallState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

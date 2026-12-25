import { api, errorText } from "../lib/api.ts";

export interface BrowserState {
  phase: "connecting" | "closed" | "open" | "lost";
  address: string;
  title: string;
  /** The owner uses it, and the bot waits. */
  control: boolean;
  problem: string;
  /** Whether a first picture is there. */
  drawn: boolean;
}

const START: BrowserState = {
  phase: "connecting",
  address: "",
  title: "",
  control: false,
  problem: "",
  drawn: false,
};

/** How long a browser may take to start before the owner can ask again. */
const START_MS = 30_000;

/** The live picture of a bot's browser, and what the owner does in it. */
export class BrowserClient {
  readonly #botId: string;
  readonly #changed: (state: BrowserState) => void;
  readonly #canvas: HTMLCanvasElement;
  #state = START;
  #socket: WebSocket | undefined;
  #ended = false;
  /** The owner asked for the browser, and it has not answered yet. It takes seconds to start. */
  #opening = false;
  #patience: ReturnType<typeof setTimeout> | undefined;
  #picture = 0;
  #waiting: Record<string, unknown>[] = [];

  constructor(botId: string, canvas: HTMLCanvasElement, changed: (state: BrowserState) => void) {
    this.#botId = botId;
    this.#canvas = canvas;
    this.#changed = changed;
    void this.#connect();
  }

  send(input: Record<string, unknown>): void {
    if (input.type === "open") {
      this.#opening = true;
      if (this.#state.phase === "closed") this.#set({ phase: "connecting", problem: "" });
      clearTimeout(this.#patience);
      this.#patience = setTimeout(() => {
        this.#opening = false;
        if (this.#state.phase === "connecting") this.#set({ phase: "closed" });
      }, START_MS);
    }
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(input));
    // Opening the browser may be asked for before the line is there. Clicks are not kept.
    else if (input.type === "open" || input.type === "control") this.#waiting.push(input);
  }

  close(): void {
    this.#ended = true;
    clearTimeout(this.#patience);
    this.#socket?.close();
  }

  #set(next: Partial<BrowserState>): void {
    if (this.#ended) return;
    this.#state = { ...this.#state, ...next };
    this.#changed(this.#state);
  }

  async #connect(): Promise<void> {
    try {
      const ticket = await api.browser.ticket({ id: this.#botId });
      if (this.#ended) return;
      const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/browser`);
      socket.binaryType = "blob";
      socket.onopen = () => {
        socket.send(ticket);
        for (const input of this.#waiting.splice(0)) socket.send(JSON.stringify(input));
      };
      socket.onmessage = ({ data }) => {
        if (data instanceof Blob) void this.#draw(data);
        else this.#read(String(data));
      };
      socket.onclose = () => this.#set({ phase: "lost", control: false });
      this.#socket = socket;
    } catch (error) {
      this.#set({ phase: "lost", problem: errorText(error, "") });
    }
  }

  #read(text: string): void {
    const message = JSON.parse(text);
    if (message.type === "closed") {
      const phase = this.#opening ? "connecting" : "closed";
      this.#set({ phase, address: "", title: "", drawn: false });
    } else if (message.type === "problem") {
      this.#opening = false;
      const { phase } = this.#state;
      const problem = String(message.text);
      this.#set({ problem, phase: phase === "connecting" ? "closed" : phase });
    } else if (message.type === "page") {
      this.#opening = false;
      const { address, title, control } = message;
      const isNew = address !== this.#state.address;
      this.#set({ phase: "open", address, title, control, ...(isNew && { problem: "" }) });
    }
  }

  async #draw(data: Blob): Promise<void> {
    const number = ++this.#picture;
    const picture = await createImageBitmap(data).catch(() => undefined);
    // A newer picture may have been faster.
    if (picture && !this.#ended && number === this.#picture) {
      const { width, height } = picture;
      if (this.#canvas.width !== width) this.#canvas.width = width;
      if (this.#canvas.height !== height) this.#canvas.height = height;
      this.#canvas.getContext("2d")?.drawImage(picture, 0, 0);
      if (!this.#state.drawn) this.#set({ drawn: true });
    }
    picture?.close();
  }
}

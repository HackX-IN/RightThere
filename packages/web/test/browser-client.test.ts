import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserClient, type BrowserState } from "../src/work/browser-client.ts";

vi.mock("../src/lib/api.ts", () => ({
  api: { browser: { ticket: async () => "ticket" } },
  errorText: (_: unknown, fallback: string) => fallback,
}));

class Line {
  static readonly OPEN = 1;
  static last: Line;
  readyState = 1;
  sent: string[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage = (_: { data: string }) => {};
  constructor() {
    Line.last = this;
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {}
  says(message: object) {
    this.onmessage({ data: JSON.stringify(message) });
  }
}

let state: BrowserState | undefined;
let client: BrowserClient;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Line);
  vi.stubGlobal("location", { origin: "http://127.0.0.1" });
  client = new BrowserClient("bot", {} as HTMLCanvasElement, (next) => {
    state = next;
  });
  await vi.advanceTimersByTimeAsync(0);
  Line.last.onopen();
  Line.last.says({ type: "closed" });
});
afterEach(() => {
  client.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows that the browser starts until the page is there", () => {
  expect(state?.phase).toBe("closed");
  client.send({ type: "open" });
  expect(state?.phase).toBe("connecting");
  // The answer to an older question may still arrive.
  Line.last.says({ type: "closed" });
  expect(state?.phase).toBe("connecting");
  Line.last.says({ type: "page", address: "", title: "", control: true });
  expect(state?.phase).toBe("open");
  Line.last.says({ type: "closed" });
  expect(state?.phase).toBe("closed");
});

it("says why the browser did not start, and offers it again", () => {
  client.send({ type: "open" });
  Line.last.says({ type: "problem", text: "No browser was found." });
  Line.last.says({ type: "closed" });
  expect(state).toMatchObject({ phase: "closed", problem: "No browser was found." });

  client.send({ type: "open" });
  expect(state).toMatchObject({ phase: "connecting", problem: "" });
  vi.advanceTimersByTime(60_000);
  expect(state?.phase).toBe("closed");
});

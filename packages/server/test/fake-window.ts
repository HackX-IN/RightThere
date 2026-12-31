import type { AskApps } from "../src/apps.ts";
import type { Touch } from "../src/control.ts";
import type { HandsAnswer, HandsLike, HandsRequest } from "../src/hands.ts";
import { NotStartedError } from "../src/tool-source.ts";
import { png } from "./pictures.ts";

type Part = NonNullable<HandsAnswer["part"]>;
const part = (kind: string, name = "", more: Partial<Part> = {}): Part => ({
  ...{ kind, names: [name], edits: false, secret: false },
  ...more,
});

/** A made-up window of 800 x 600 at 100, 50 that notes what is done to it. No real screen is touched. */
export function fakeWindow(paint = "C:\\Program Files\\WindowsApps\\Paint\\mspaint.exe") {
  const done: HandsRequest[] = [];
  const bounds: [number, number, number, number] = [100, 50, 800, 600];
  let shade = 0;
  let touched: ((what: Touch) => void) | undefined;
  /** By the left edge of a column that is 100 wide, for where the window is at first. */
  const parts: Record<number, Part> = {
    100: part("Custom", "Canvas"),
    200: part("Button", "Send"),
    300: part("Button", "Bold"),
    400: part("Edit", "Text", { edits: true }),
    500: part("Edit", "", { edits: true, secret: true }),
    600: part("Button", "\ue724"),
    700: part("Button", "Löschen"),
    800: part("Button", "Αποστολή"),
  };
  const window = {
    done,
    bounds,
    parts,
    focused: part("Edit", "Text", { edits: true }),
    /** Another window lies over it, such as RightThere after a click on "Allow". */
    isCovered: false,
    /** Called in the middle of each action. */
    during: undefined as undefined | ((request: HandsRequest) => Promise<void> | void),
    windows: [
      { id: "1", title: "Untitled - Paint", path: paint, names: ["Paint"] },
      { id: "2", title: "Bank", path: "C:\\Program Files\\Google\\Chrome\\chrome.exe" },
    ],
    get isWatched() {
      return touched !== undefined;
    },
    /** The whole window looks different. */
    change: () => {
      shade = (shade + 100) % 256;
    },
    touch: (what: Touch = "input") => touched?.(what),
  };
  const askApps: AskApps = async ({ action }) =>
    action === "windows" ? { windows: window.windows } : { done: true };
  const hands: HandsLike = {
    watch: async (listener) => {
      touched = listener;
      return () => {
        if (touched === listener) touched = undefined;
      };
    },
    ask: async (request, signal) => {
      signal?.throwIfAborted();
      done.push(request);
      const { action, x } = request as HandsRequest & { x: number };
      if (action === "front") {
        if (!touched) throw new NotStartedError("Nobody watches for the owner's hands.");
        window.isCovered = false;
        return { done: true };
      }
      if (action === "at" && window.isCovered) {
        throw new NotStartedError("Something else is over the window at this place.");
      }
      if (action === "at")
        return { part: window.parts[Math.floor((x - bounds[0]) / 100 + 1) * 100] };
      if (action === "focused") return { part: window.focused };
      if (action === "capture") {
        const look = shade.toString(16).padStart(2, "0").repeat(1536);
        const { maxSide } = request as { maxSide?: number };
        if (!maxSide) return { bounds: [...bounds], look };
        const image = Buffer.from(png(400, 300)).toString("base64");
        return { bounds: [...bounds], look, size: [400, 300], image };
      }
      await window.during?.(request);
      if (signal?.aborted) throw new NotStartedError("Stopped.");
      return { done: true };
    },
    close: () => {},
  };
  const looks = ["capture", "at", "focused", "front"];
  const acts = () => done.filter(({ action }) => !looks.includes(action));
  return Object.assign(window, { askApps, hands, acts });
}

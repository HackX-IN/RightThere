import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from "electron";
import { z } from "zod";

const side = z.number().min(-100_000).max(100_000);
const length = z.number().positive().max(100_000);
export const guideMessage = z.object({
  type: z.literal("guide"),
  id: z.int(),
  /** Left, top, width and height: real pixels on Windows, points on macOS. */
  box: z.tuple([side, side, length, length]),
  label: z.string().min(1).max(100),
  from: z.string().max(100),
  seconds: z.number().positive().max(60),
});
export type GuideRequest = z.infer<typeof guideMessage>;

/** Room between the thing and the line around it. */
const GAP = 6;
const LABEL_HEIGHT = 44;
const LABEL_WIDTH = 340;

const overlaps = (a: Rectangle, b: Rectangle) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export interface Layout {
  window: Rectangle;
  /** Both inside the window. */
  frame: Rectangle;
  label: Rectangle;
}

/** Where the box and its label go. The label stays on the same monitor, under the box or over it. */
export function layOut(box: Rectangle, screen: Rectangle): Layout | undefined {
  if (!overlaps(box, screen)) return undefined;
  const left = Math.max(screen.x, Math.floor(box.x - GAP));
  const top = Math.max(screen.y, Math.floor(box.y - GAP));
  const right = Math.min(screen.x + screen.width, Math.ceil(box.x + box.width + GAP));
  const bottom = Math.min(screen.y + screen.height, Math.ceil(box.y + box.height + GAP));
  const frame = { x: left, y: top, width: right - left, height: bottom - top };
  const width = Math.min(LABEL_WIDTH, screen.width);
  const middle = left + frame.width / 2 - width / 2;
  const x = Math.round(Math.min(Math.max(middle, screen.x), screen.x + screen.width - width));
  const under = bottom + LABEL_HEIGHT <= screen.y + screen.height;
  const over = top - LABEL_HEIGHT >= screen.y;
  // For something as high as the monitor it goes inside.
  const y = under ? bottom : over ? top - LABEL_HEIGHT : bottom - LABEL_HEIGHT;
  const label = { x, y, width, height: LABEL_HEIGHT };
  const window = {
    x: Math.min(frame.x, label.x),
    y: Math.min(frame.y, label.y),
    width: 0,
    height: 0,
  };
  window.width = Math.max(right, x + width) - window.x;
  window.height = Math.max(bottom, y + LABEL_HEIGHT) - window.y;
  const inside = (one: Rectangle) => ({ ...one, x: one.x - window.x, y: one.y - window.y });
  return { window, frame: inside(frame), label: inside(label) };
}

const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (letter) => `&#${letter.codePointAt(0)};`);
const placed = ({ x, y, width, height }: Rectangle) =>
  `left:${x}px;top:${y}px;width:${width}px;height:${height}px`;

/** A page without scripts. What the bot wrote is text in it and nothing else. */
export function guidePage({ frame, label }: Layout, text: string, from: string): string {
  return `<!doctype html><html><head><meta charset="UTF-8">
<meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
html, body { margin: 0; overflow: hidden; background: transparent; }
div { position: absolute; box-sizing: border-box; }
.frame { border: 3px solid #19c2a5; border-radius: 10px; box-shadow: 0 0 0 1.5px #ffffffd9, inset 0 0 0 1.5px #ffffffd9; animation: call 900ms ease-out 2; }
.label { display: flex; align-items: center; justify-content: center; }
.label span { max-width: 100%; box-sizing: border-box; padding: 6px 12px; border-radius: 9px; background: #171717; color: #fff; font: 500 13px/20px system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 0 0 1px #ffffff40; }
.label b { color: #5fe0c8; font-weight: 600; }
@keyframes call { 50% { border-color: #5fe0c8; opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .frame { animation: none; } }
</style></head><body>
<div class="frame" style="${placed(frame)}"></div>
<div class="label" style="${placed(label)}"><span><b>${escaped(from)}</b> ${escaped(text)}</span></div>
</body></html>`;
}

/** The parts of Electron it uses, so that tests can stand in for them. */
export interface GuideParts {
  platform: NodeJS.Platform;
  create: (options: BrowserWindowConstructorOptions) => BrowserWindow;
  /** From what the system's accessibility says to what windows are placed with. */
  toDip: (box: Rectangle) => Rectangle;
  screenAt: (box: Rectangle) => Rectangle;
  /** Calls `pressed` for Esc in any program, until what it gives back is called. */
  onEscape: (pressed: () => void) => () => void;
}

/**
 * Draws a box around something on the screen (decision 77). The mouse goes through it and it never has
 * the keyboard, so the owner uses the program underneath as if it were not there.
 */
export class GuideOverlay {
  readonly #parts: GuideParts;
  #hide: (() => void) | undefined;

  constructor(parts: GuideParts) {
    this.#parts = parts;
  }

  /** Only one at a time: a new one takes the place of the last. */
  async show({ box, label, from, seconds }: GuideRequest): Promise<boolean> {
    this.hide();
    const { platform, create, toDip, screenAt, onEscape } = this.#parts;
    const [x, y, width, height] = box;
    const wanted = toDip({ x, y, width, height });
    const layout = layOut(wanted, screenAt(wanted));
    if (!layout) return false;
    const mac = platform === "darwin";
    const window = create({
      ...layout.window,
      ...{ show: false, frame: false, transparent: true, hasShadow: false, roundedCorners: false },
      ...{ focusable: false, resizable: false, movable: false, skipTaskbar: true },
      ...{ minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true },
      title: "RightThere",
      // Otherwise macOS pushes it down from the menu bar, and the box is in the wrong place.
      ...(mac && { enableLargerThanScreen: true }),
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
    });
    let over = false;
    let timer: NodeJS.Timeout | undefined;
    let forget = () => {};
    const hide = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      forget();
      if (this.#hide === hide) this.#hide = undefined;
      if (!window.isDestroyed()) window.destroy();
    };
    this.#hide = hide;
    window.once("closed", hide);
    try {
      window.setIgnoreMouseEvents(true);
      window.setAlwaysOnTop(true, "screen-saver");
      if (mac) {
        // Also over a program that fills the screen, and without taking our icon from the Dock.
        window.setVisibleOnAllWorkspaces(true, {
          ...{ visibleOnFullScreen: true, skipTransformProcessType: true },
        });
      }
      const page = guidePage(layout, label, from);
      await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
      if (over) return false;
      // Without the focus: the owner may be typing.
      window.showInactive();
      // Windows sizes a new window by the main monitor's scale, so on another one it is placed again.
      window.setBounds(layout.window);
      timer = setTimeout(hide, seconds * 1000);
      forget = onEscape(hide);
      return true;
    } catch {
      hide();
      return false;
    }
  }

  hide(): void {
    this.#hide?.();
  }
}

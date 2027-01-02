import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from "electron";
import { z } from "zod";

const WIDTH = 440;
const START_HEIGHT = 160;
/** Its page leaves room of its own around the panel. */
const FROM_EDGE = 0;

/** What its page may ask: a height, 0 to hide it, or the keyboard back to the program before. */
export const talkChange = z.union([z.int().min(0).max(600), z.literal("back")]);

/** The parts of Electron it uses, so that tests can stand in for them. */
export interface TalkParts {
  platform: NodeJS.Platform;
  create: (options: BrowserWindowConstructorOptions) => BrowserWindow;
  preload: string;
  /** The part of the monitor with the mouse on it that programs can use. */
  room: () => Rectangle;
  /** Calls `pressed` for these keys in any program. Undefined when another program has them. */
  onKeys: (keys: string, pressed: () => void) => (() => void) | undefined;
}

/**
 * The small window for talking from any program. The system tells only that the keys went down, so the
 * window takes the keyboard while they are held: its page then sees them go up. That needs no program
 * that watches every key, and it gives the keyboard back right after.
 */
export class TalkWindow {
  readonly #parts: TalkParts;
  #window: BrowserWindow | undefined;
  #forget: (() => void) | undefined;
  #keys = "";
  #address: string | undefined;
  #loaded: Promise<unknown> | undefined;

  constructor(parts: TalkParts) {
    this.#parts = parts;
  }

  /** Whether another program has the keys that the owner chose. */
  get isTaken(): boolean {
    return this.#keys !== "" && !this.#forget;
  }

  get contents() {
    return this.#window?.webContents;
  }

  /** Follows the owner's choice and the server that the app shows. Without keys there is no window. */
  use(keys: string, address: string | undefined): void {
    if (keys !== this.#keys || this.isTaken) {
      this.#forget?.();
      this.#keys = keys;
      this.#forget = keys ? this.#parts.onKeys(keys, () => void this.#press()) : undefined;
    }
    if (address !== this.#address || !keys) this.#close();
    this.#address = address;
    // Loaded before it is needed, or the first words would be lost.
    if (keys && address) this.#open();
  }

  change(change: z.infer<typeof talkChange>): void {
    const window = this.#window;
    if (!window) return;
    if (change === "back") this.#giveBack(window);
    else if (change === 0) {
      if (window.isFocused()) this.#giveBack(window);
      window.hide();
    } else window.setBounds(this.#place(change));
  }

  close(): void {
    this.#forget?.();
    this.#forget = undefined;
    this.#keys = "";
    this.#close();
  }

  async #press(): Promise<void> {
    if (!this.#address) return;
    const window = this.#open();
    if (!window.isVisible()) {
      window.setBounds(this.#place(START_HEIGHT));
      window.show();
    }
    window.focus();
    await this.#loaded;
    if (!window.isDestroyed()) window.webContents.send("talk", this.#keys);
  }

  /** At the top of the monitor, below the menu bar of a Mac. It grows downwards, so the bot stays put. */
  #place(height: number): Rectangle {
    const { x, y, width } = this.#parts.room();
    const wide = Math.min(WIDTH, width);
    return {
      x: Math.round(x + (width - wide) / 2),
      y: Math.round(y + FROM_EDGE),
      width: wide,
      height,
    };
  }

  #open(): BrowserWindow {
    if (this.#window) return this.#window;
    const { platform, create, preload } = this.#parts;
    const mac = platform === "darwin";
    const window = create({
      ...this.#place(START_HEIGHT),
      ...{ show: false, frame: false, transparent: true, hasShadow: false, roundedCorners: false },
      ...{ resizable: false, minimizable: false, maximizable: false, fullscreenable: false },
      ...{ skipTaskbar: true, alwaysOnTop: true },
      // Takes the keyboard on a Mac without bringing the whole app to the front.
      ...(mac && { type: "panel" }),
      title: "Talk to RightThere",
      webPreferences: {
        preload,
        ...{ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true },
        ...{ spellcheck: false, backgroundThrottling: false },
        // It speaks after a key that the page itself did not get.
        autoplayPolicy: "no-user-gesture-required",
      },
    });
    this.#window = window;
    this.#stayOnTop(window);
    if (mac) {
      window.setVisibleOnAllWorkspaces(true, {
        ...{ visibleOnFullScreen: true, skipTransformProcessType: true },
      });
    }
    window.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    window.once("closed", () => {
      if (this.#window === window) this.#window = undefined;
    });
    // The next press makes a new one.
    window.webContents.on("render-process-gone", () => this.#close());
    this.#loaded = window.loadURL(`${this.#address}/?talk`).catch(() => {
      // The server is gone or restarts. Nothing is recorded meanwhile.
      if (this.#window === window) this.#close();
    });
    return window;
  }

  #stayOnTop(window: BrowserWindow): void {
    // On Windows "floating" goes behind the taskbar and with that behind other programs.
    window.setAlwaysOnTop(true, this.#parts.platform === "darwin" ? "floating" : "pop-up-menu");
  }

  /** The program that the owner was typing in gets the keyboard. */
  #giveBack(window: BrowserWindow): void {
    // Windows gives it to the next window below. Among those on top that is the taskbar or a widget.
    const isWindows = this.#parts.platform === "win32";
    if (isWindows) window.setAlwaysOnTop(false);
    window.blur();
    if (isWindows) this.#stayOnTop(window);
  }

  #close(): void {
    const window = this.#window;
    this.#window = undefined;
    if (window && !window.isDestroyed()) window.destroy();
  }
}

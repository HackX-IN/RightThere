import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loginProgram } from "./installer.ts";

export const HIDDEN = "--hidden";

/** Keys as Electron names them, always with one that nobody types with. */
const shortcut = z
  .string()
  .regex(
    /^$|^(?=.*(?:Control|Alt|Super)\+|(?:Shift\+)?F\d)(?:Control\+)?(?:Alt\+)?(?:Shift\+)?(?:Super\+)?(?:[A-Z\d]|F(?:[1-9]|1\d|2[0-4])|Space)$/,
  );

const saved = z.object({
  background: z.boolean(),
  zoom: z.number().min(0.5).max(2),
  /** The daily question to GitHub whether there is a newer version. */
  updates: z.boolean().default(true),
  /** The keys to talk with from any program. None until the owner chooses them. */
  talk: shortcut.default(""),
});
export const changedChoices = z.strictObject({
  background: saved.shape.background.optional(),
  zoom: saved.shape.zoom.optional(),
  updates: z.boolean().optional(),
  talk: shortcut.optional(),
  login: z.boolean().optional(),
});

interface App {
  isPackaged: boolean;
  getPath(name: "userData"): string;
  getLoginItemSettings(options?: { args?: string[] }): { openAtLogin: boolean };
  setLoginItemSettings(settings: { openAtLogin: boolean; args?: string[] }): void;
}

/** What the owner chose for the app on this computer. */
export class Choices {
  readonly #app: App;

  /** Installed from the Microsoft Store, where only Windows itself can add it to the start. */
  readonly #store: boolean;

  constructor(app: App, store = false) {
    this.#app = app;
    this.#store = store;
  }

  read() {
    const { openAtLogin: login } = this.#app.getLoginItemSettings(
      loginProgram(process.execPath, [HIDDEN]),
    );
    // While it is not installed, the computer would start plain Electron.
    const canLogin = this.#app.isPackaged && !this.#store;
    return { ...this.#saved(), login, canLogin, store: this.#store };
  }

  save({ login, ...change }: z.infer<typeof changedChoices>): void {
    if (Object.keys(change).length > 0) {
      // In one step, so that a power cut leaves the old choices and not half a file.
      const file = this.#file();
      writeFileSync(`${file}.new`, JSON.stringify({ ...this.#saved(), ...change }), {
        flush: true,
      });
      renameSync(`${file}.new`, file);
    }
    if (login !== undefined && this.#app.isPackaged && !this.#store) {
      this.#app.setLoginItemSettings({
        openAtLogin: login,
        ...loginProgram(process.execPath, [HIDDEN]),
      });
    }
  }

  #saved(): z.infer<typeof saved> {
    try {
      return saved.parse(JSON.parse(readFileSync(this.#file(), "utf8")));
    } catch {
      // Nothing chosen yet.
      // Schedules, Telegram and meetings need the app to go on when its window is closed.
      return { background: true, zoom: 1, updates: true, talk: "" };
    }
  }

  #file(): string {
    return join(this.#app.getPath("userData"), "choices.json");
  }
}

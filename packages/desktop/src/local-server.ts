import { extname, join } from "node:path";
import { type UtilityProcess, utilityProcess } from "electron";
import { z } from "zod";

const START_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 8_000;
const PORT_IN_USE = 98;

const readyMessage = z.object({
  type: z.literal("ready"),
  port: z.number().int().positive(),
  token: z.string().min(32),
});

export class ServerError extends Error {}

/** Runs the RightThere server as a child of the app. */
export class LocalServer {
  #child: UtilityProcess | undefined;
  #stopping = false;
  readonly #onCrash: () => void;

  constructor(onCrash: () => void) {
    this.#onCrash = onCrash;
  }

  start(): Promise<{ origin: string; key: string }> {
    this.#stopping = false;
    // The installed app holds JavaScript instead. See pack/make.ts.
    const file = `../../server/src/main${extname(import.meta.filename)}`;
    const child = utilityProcess.fork(join(import.meta.dirname, file), [], {
      serviceName: "RightThere server",
      stdio: "inherit",
    });
    this.#child = child;
    return new Promise((resolve, reject) => {
      let ready = false;
      const timer = setTimeout(() => {
        child.kill();
        reject(new ServerError("RightThere took too long to start."));
      }, START_TIMEOUT_MS);
      child.once("message", (message: unknown) => {
        const parsed = readyMessage.safeParse(message);
        if (!parsed.success) return child.kill();
        clearTimeout(timer);
        ready = true;
        resolve({ origin: `http://127.0.0.1:${parsed.data.port}`, key: parsed.data.token });
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        if (this.#child === child) this.#child = undefined;
        if (ready) {
          if (!this.#stopping) this.#onCrash();
          return;
        }
        reject(
          new ServerError(
            code === PORT_IN_USE
              ? "RightThere is already running on this computer, or another program uses its port. Close it and try again."
              : "RightThere could not start on this computer.",
          ),
        );
      });
    });
  }

  /** Lets replies in progress be saved first, but does not wait forever. */
  async stop(): Promise<void> {
    const child = this.#child;
    if (!child) return;
    this.#stopping = true;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => child.kill(), STOP_TIMEOUT_MS);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.postMessage("close");
    });
  }
}

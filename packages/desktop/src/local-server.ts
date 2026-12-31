import { extname, join } from "node:path";
import { type UtilityProcess, utilityProcess } from "electron";
import { z } from "zod";
import { type GuideRequest, guideMessage } from "./guide.ts";

const START_TIMEOUT_MS = 30_000;
/** A new version first copies everything the owner has. */
const UPDATE_TIMEOUT_MS = 15 * 60_000;
const STOP_TIMEOUT_MS = 8_000;
const DUE_TIMEOUT_MS = 1_000;
const PORT_IN_USE = 98;

const failedMessage = z.object({ type: z.literal("failed"), reason: z.string().max(2000) });
const updatingMessage = z.object({ type: z.literal("updating") });
const readyMessage = z.object({
  type: z.literal("ready"),
  port: z.number().int().positive(),
  token: z.string().min(32),
});

const busyMessage = z.object({ type: z.literal("busy"), on: z.boolean() });
const dueMessage = z.object({
  type: z.literal("due"),
  due: z.object({ title: z.string().max(200), at: z.number() }).nullable(),
});
export type Due = z.infer<typeof dueMessage>["due"];

export class ServerError extends Error {}

/** Runs the RightThere server as a child of the app. */
export class LocalServer {
  #child: UtilityProcess | undefined;
  #stopping = false;
  readonly #onCrash: () => void;
  readonly #onBusy: (on: boolean) => void;
  readonly #onGuide: (request: GuideRequest) => Promise<boolean>;

  constructor(
    onCrash: () => void,
    onBusy: (on: boolean) => void = () => {},
    onGuide: (request: GuideRequest) => Promise<boolean> = async () => false,
  ) {
    this.#onCrash = onCrash;
    this.#onBusy = onBusy;
    this.#onGuide = onGuide;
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
      let reason = "";
      const tooLong = () => {
        child.kill();
        reject(new ServerError("RightThere took too long to start."));
      };
      let timer = setTimeout(tooLong, START_TIMEOUT_MS);
      child.on("message", (message: unknown) => {
        const busy = busyMessage.safeParse(message);
        if (busy.success) return this.#onBusy(busy.data.on);
        const guide = guideMessage.safeParse(message);
        if (guide.success) {
          const { id } = guide.data;
          const answer = (shown: boolean) => child.postMessage({ type: "guided", id, shown });
          return void this.#onGuide(guide.data).then(answer, () => answer(false));
        }
        if (ready) return;
        if (updatingMessage.safeParse(message).success) {
          clearTimeout(timer);
          timer = setTimeout(tooLong, UPDATE_TIMEOUT_MS);
          return;
        }
        const failed = failedMessage.safeParse(message);
        if (failed.success) {
          reason = `\n\n${failed.data.reason}`;
          return;
        }
        const parsed = readyMessage.safeParse(message);
        if (!parsed.success) return child.kill();
        clearTimeout(timer);
        ready = true;
        resolve({ origin: `http://127.0.0.1:${parsed.data.port}`, key: parsed.data.token });
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        this.#onBusy(false);
        if (this.#child === child) this.#child = undefined;
        if (ready) {
          if (!this.#stopping) this.#onCrash();
          return;
        }
        reject(
          new ServerError(
            code === PORT_IN_USE
              ? "RightThere is already running on this computer, or another program uses its port. Close it and try again."
              : `RightThere could not start on this computer.${reason}`,
          ),
        );
      });
    });
  }

  /** The schedule that would be missed by quitting now. Null when there is none, or no answer. */
  async due(): Promise<Due> {
    const child = this.#child;
    if (!child) return null;
    return new Promise((resolve) => {
      const done = (due: Due) => {
        clearTimeout(timer);
        child.off("message", look);
        resolve(due);
      };
      const look = (message: unknown) => {
        const parsed = dueMessage.safeParse(message);
        if (parsed.success) done(parsed.data.due);
      };
      const timer = setTimeout(() => done(null), DUE_TIMEOUT_MS);
      child.on("message", look);
      child.postMessage("due");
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

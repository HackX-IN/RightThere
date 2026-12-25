const WINDOW_MS = 10 * 60_000;
const DELAYS_MS = [500, 5_000, 30_000];

/** How long to wait before the server starts again. Nothing when it keeps stopping. */
export class Restarts {
  #times: number[] = [];

  next(now = Date.now()): number | undefined {
    this.#times = this.#times.filter((time) => now - time < WINDOW_MS);
    const delay = DELAYS_MS[this.#times.length];
    if (delay !== undefined) this.#times.push(now);
    return delay;
  }
}

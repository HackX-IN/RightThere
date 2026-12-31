/**
 * Uses the real mouse and keyboard on Windows or macOS. Run it by hand:
 * `node packages/server/test/hands-live.ts "Paint"`, with that program open on an empty page.
 * It draws a rectangle, then keeps drawing until you touch the mouse, and says how long that took.
 */
import { Apps } from "../src/apps.ts";
import { Hands } from "../src/hands.ts";

const say = (what: string, ok: unknown) => console.log(ok ? "ok  " : "FAIL", what);
const program = process.argv[2] ?? "Paint";
const hands = new Hands();
const window = await new Apps().find(program, "", "", AbortSignal.timeout(60_000));
const target = { window: window.id, title: window.title, allowed: [window.path] };

const seen = await hands.ask({ action: "capture", ...target, maxSide: 1456, maxPixels: 1_150_000 });
say(`takes a picture of ${window.title}: ${seen.size?.join(" x ")}`, seen.image && seen.size);
const [left = 0, top = 0, width = 0, height = 0] = seen.bounds ?? [];
const at = (x: number, y: number) => [Math.round(left + width * x), Math.round(top + height * y)];

console.log("Take your hands off the mouse and keyboard. It starts in 3 seconds.");
await new Promise((resolve) => setTimeout(resolve, 3000));

let touchedAt = 0;
let kind = "";
const stop = new AbortController();
const end = await hands.watch(
  (what) => {
    touchedAt ||= performance.now();
    kind ||= what;
    stop.abort();
  },
  () => {
    console.log("FAIL the watch was lost");
    stop.abort();
  },
);
const drag = async (from: [number, number], to: [number, number]) => {
  const [x, y] = at(...from);
  const [toX, toY] = at(...to);
  await hands.ask({ action: "drag", ...target, bounds: seen.bounds, x, y, toX, toY }, stop.signal);
};
const corners: [number, number][] = [
  [0.4, 0.5],
  [0.6, 0.5],
  [0.6, 0.7],
  [0.4, 0.7],
  [0.4, 0.5],
];
try {
  for (let i = 1; i < corners.length; i++) {
    await drag(corners[i - 1] as [number, number], corners[i] as [number, number]);
  }
  say("its own clicks did not look like yours", !touchedAt);
  console.log("Now move the mouse, or press Esc twice, while it draws.");
  for (let i = 0; i < 200 && !stop.signal.aborted; i++) await drag([0.45, 0.6], [0.55, 0.6]);
  say("noticed you", false);
} catch (error) {
  const after = performance.now() - touchedAt;
  say(`noticed you (${kind || "nothing"}): ${(error as Error).message}`, touchedAt);
  console.log(`From the notice to the end of the last action: ${after.toFixed(1)} ms.`);
  console.log(`From your hand to the notice, as the helper measured it: ${hands.late ?? "?"} ms.`);
}
end();
hands.close();

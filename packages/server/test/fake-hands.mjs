/** Stands in for the helpers that use the mouse: the same lines, and nothing is ever touched. */
import { createInterface } from "node:readline";

const mode = process.argv[2];
const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
if (mode === "dead") process.exit(1);
if (mode === "nonsense") process.stdout.write("Add-Type : something went wrong\n");
if (mode !== "nonsense") say({ ready: true });
let busy;
let armed = false;
createInterface({ input: process.stdin })
  .on("line", (text) => {
    if (/[^ -~]/.test(text)) return process.exit(2);
    const { id, action, ...rest } = JSON.parse(text);
    const answer = (value) => say({ id, answer: value });
    if (action === "halt") {
      busy?.({ taken: true });
      busy = undefined;
    } else if (action === "arm") {
      armed = true;
      answer({ done: true });
    } else if (["watch", "unwatch"].includes(action)) answer({ done: true });
    else if (action === "capture") {
      answer({ bounds: [0, 0, 10, 10], look: "00".repeat(1536), size: [1, 1], image: "AA==" });
    } else if (!armed) answer({ taken: true, untouched: true });
    else if (rest.text === "touch") {
      armed = false;
      say({ touch: "input", late: 1 });
      answer({ taken: true, untouched: true });
    } else if (rest.text === "slow") busy = answer;
    else if (rest.text === "die") process.exit(1);
    else if (rest.text === "partly") answer({ refused: "In the way.", untouched: false });
    else if (rest.text === "refuse") answer({ refused: `No ${rest.what}.`, untouched: true });
    else answer({ done: true });
  })
  .on("close", () => process.exit(0));

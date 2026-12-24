import { handoff, modifiedAt, newestChange, readInput } from "./lib.mjs";

const STALE_MS = 30 * 60_000;

// stop_hook_active means this hook already asked once this turn.
if (!readInput().stop_hook_active) {
  const written = modifiedAt(handoff);
  if (newestChange() > written && Date.now() - written > STALE_MS) {
    console.log(
      JSON.stringify({
        decision: "block",
        reason:
          "docs/HANDOFF.md is over 30 minutes old and files changed since. Update it with the handoff skill, then finish your answer.",
      }),
    );
  }
}

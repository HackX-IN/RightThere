---
paths:
  - "packages/server/src/prompt.ts"
  - "packages/server/src/outside.ts"
  - "packages/server/src/schedules.ts"
  - "packages/server/src/meetings.ts"
  - "packages/server/src/browser.ts"
  - "packages/server/src/code-runner.ts"
  - "packages/server/src/toolbox.ts"
  - "packages/web/src/bots/ready-bots.ts"
---

# Model-facing text

- Follow `docs/bot-prompts.md`, and change it together with the text. A bot's instructions live in
  `prompt.ts`. A tool's name, description and input schema stand together in the file of its source.
  Permission checks live only in `toolbox.ts`.
- Changing the name, description or schema of a tool resets the owner's permission for it.
- A prompt is never a security control. Enforce the rule in code, then explain it in the prompt.
- Put stable text first and changing text last, so provider caches keep working.
- Wrap outside content with `outside()` from `outside.ts`. Never join it in by hand.
- Say what to do and why, in plain words. No threats, no capitals for emphasis.
- A wording change needs a test or a recorded before-and-after comparison.

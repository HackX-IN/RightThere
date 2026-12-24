---
paths:
  - "**/*.prompt.ts"
  - "**/*.tool.ts"
---

# Model-facing text

- Follow `docs/bot-prompts.md`. Instructions live in `*.prompt.ts`; a tool's name, description and
  input schema live together in `*.tool.ts`. Execution and permission checks live elsewhere.
- A prompt is never a security control. Enforce the rule in code, then explain it in the prompt.
- Put stable text first and changing text last, so provider caches keep working.
- Wrap outside content with the shared untrusted-content helper. Never join it in by hand.
- Say what to do and why, in plain words. No threats, no capitals for emphasis.
- A wording change needs a test or a recorded before-and-after comparison.

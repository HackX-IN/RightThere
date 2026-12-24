# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phase 0, foundation.** The owner approved starting the risk tests. The repo is local only; it has no
remote yet.

## Done

- Repo, pnpm workspace, strict TypeScript, Biome, Vitest and a CI file. CI has never run: there is
  no remote repository.
- Agent setup: `AGENTS.md`, `CLAUDE.md`, rules, project skills, hooks and the docs in `docs/`.
  The guard hook has tests and blocked a fake token in a live session. A fresh session found the next
  step from the repo alone. The stop hook was only tested by running it directly.
- `pnpm check` passes on Windows: 35 tests. No code review or security review has been done yet.
- `packages/llm`: `ClaudeCliEngine`, which streams a reply from the installed Claude Code. Tested only
  against `test/fake-claude.mjs`. **Never run against the real CLI.**

## Next

1. Run `node spikes/claude-cli.ts`. It uses a little of the owner's Claude plan. Record the first-text
   time, and whether the bot can see the account's email. If it can, plan the fix in `docs/security.md`.
2. Write the missing Phase 0 tests. `spikes/package.json` already names their scripts, but these files
   do not exist: `meeting-join/loopback.ts`, `meeting-join/join-meet.ts`, `miniapp-mic/server.ts`,
   `local-speech/bench.ts`.
   - Meeting: prove in a local page that a made-up microphone is heard and remote audio is captured,
     then try a real Google Meet.
   - Mini App: check Telegram's signed data and the allowed user ID before serving anything.
   - Speech: measure speed against real time on this PC.
3. Try Codex the same way through `codex app-server`.
4. Record the results in `docs/product.md` and `docs/decisions.md`, then ask to start Phase 1.

## Waiting on the owner

- A Telegram bot token and their numeric user ID, typed into `.env` by them.
- A test Google Meet link.
- Permission to download speech models: Kokoro int8 (about 103 MB) and Parakeet v3 int8 (about 488 MB)
  from the sherpa-onnx GitHub releases.
- Codex CLI installed and signed in.
- Whether Composio should be offered later as an optional connector.

## Watch out

- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker, Rust or CMake. Claude Code 2.1.330 is
  installed and signed in on a Pro plan.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- Kokoro may pull in espeak-ng, which is GPL-3.0. Check the exact package before shipping it.

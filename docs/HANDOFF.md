# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phase 1, core app.** Phase 0 is closed with three tests parked (see `docs/product.md`). The backend of
Phase 1 works. The app itself waits for the owner to pick a design direction. No remote repository yet.

## Done

- Phase 0: results are in the risk table in `docs/product.md`.
- `packages/llm`: `ClaudeCliEngine` streams from the real Claude Code. It removes the account's email
  from replies and stops `@path` from reading files; both were checked against the real CLI.
- `packages/server`: SQLite, encrypted vault, encrypted backup, bots, chats, groups, memory, skills,
  artifacts, chat summaries, and an oRPC API on 127.0.0.1 with a token.
  `node packages/server/test/live.ts` ran two real bots through a handover, a saved memory, an artifact
  and a hard kill in mid-reply. It uses a little of the owner's plan.
- `docs/design/build-directions.mjs <folder>` makes the three design mockups.
- `pnpm check` passes on Windows. CI and macOS have never run.
- Reviews: quick code reviews of the spikes and the server; findings fixed. The `security-review` skill
  needs a remote and could not run, so the server had only our own `security-check`.

## Next

1. Record the chosen direction in `docs/decisions.md`, then build the web UI and the Electron shell.
2. Local/Remote switch, sign-in for the browser, and a sandboxed frame for HTML artifacts.
3. `CodexEngine` from `spikes/codex-cli.ts`, once the owner has signed in to Codex.
4. API-key engines (optional providers), using the vault.

## Waiting on the owner

- Pick a design direction: 1 Signal, 2 Lit windows or 3 Script.
- Run `codex login`, then `pnpm codex` in `spikes/` tests a reply.
- In `.env`, typed by them: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USER_ID`, `MINIAPP_PUBLIC_URL` and
  `MEET_URL`. Then run `pnpm miniapp` and `pnpm meeting:join` in `spikes/`.
- Whether to put the repo on GitHub, public or private.
- Whether Composio should be offered later as an optional connector.

## Watch out

- Bots have no tools yet. They save memory and artifacts with `<remember>` and `<artifact>` blocks in
  the reply (`reply.ts`). Skills are sent in full until tools exist in Phase 2.
- In a group, a message without a mention goes to the bot that spoke last.
- pnpm refuses packages younger than a day. Do not let it add `minimumReleaseAgeExclude`; pin an older
  version instead.
- sherpa-onnx 2 has no English pronunciation built in. Kokoro needs a word list we supply.
- Remote audio reaches Web Audio in Chrome only while a media element also plays it.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker, Rust or CMake.

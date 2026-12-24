# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phase 1, core app.** The server and the web app work together. The Electron shell and Codex are
missing. Phase 0 is closed with three tests parked (see `docs/product.md`). No remote repository yet.

Run it: `pnpm --filter @rightthere/web build`, then `node packages/server/src/main.ts`, then open
http://127.0.0.1:8786 and enter the key from `~/.rightthere/access-token`.

## Done

- Phase 0: results are in the risk table in `docs/product.md`.
- `packages/llm`: `ClaudeCliEngine` streams from the real Claude Code. It removes the account's email
  from replies and stops `@path` from reading files; both were checked against the real CLI.
- `packages/server`: SQLite, encrypted vault, encrypted backup, bots, chats, groups, memory, skills,
  artifacts, chat summaries, and an oRPC API on 127.0.0.1 with a token.
  `node packages/server/test/live.ts` ran two real bots through a handover, a saved memory, an artifact
  and a hard kill in mid-reply. It uses a little of the owner's plan.
- `packages/web`: every screen of Phase 1, following Rakazo (decision 18): sign-in, first run, chat list,
  direct and group chats, bot and group panels, skills, artifacts with charts, settings, vault and
  backup. Dark, light and phone sizes. The bot characters, the Peekers, are our own drawings.
- `node packages/server/test/preview.ts 8799` runs the app with made-up data and scripted replies, so
  screens can be checked without using a plan. `pnpm --filter @rightthere/web peekers` adds a sheet of
  all characters at `/test/peekers.html`.
- `pnpm check` passes on Windows. CI and macOS have never run.
- Reviews: quick code reviews of the spikes, the server and the web app; findings fixed. The `security-review` skill
  needs a remote and could not run, so the server had only our own `security-check`.

## Next

1. Electron shell that starts the server and hands the key to the page, so nobody has to type it.
2. Local/Remote switch.
3. `CodexEngine` from `spikes/codex-cli.ts`, once the owner has signed in to Codex.
4. API-key engines (optional providers), using the vault.

Not tested yet: the web app with a real Claude reply, a real phone, a screen reader, and restoring a
backup from the settings screen.

## Waiting on the owner

- Run `codex login`, then `pnpm codex` in `spikes/` tests a reply.
- In `.env`, typed by them: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USER_ID`, `MINIAPP_PUBLIC_URL` and
  `MEET_URL`. Then run `pnpm miniapp` and `pnpm meeting:join` in `spikes/`.
- Whether to put the repo on GitHub, public or private.
- Whether Composio should be offered later as an optional connector.

## Watch out

- Windows has no San Francisco font, which Rakazo relies on. Inter ships with the app; keep it.
- After changing `packages/web`, build it again; the server only serves `packages/web/dist`.
- Bots have no tools yet. They save memory and artifacts with `<remember>` and `<artifact>` blocks in
  the reply (`reply.ts`). Skills are sent in full until tools exist in Phase 2.
- In a group, a message without a mention goes to the bot that spoke last.
- pnpm refuses packages younger than a day. Do not let it add `minimumReleaseAgeExclude`; pin an older
  version instead.
- sherpa-onnx 2 has no English pronunciation built in. Kokoro needs a word list we supply.
- Remote audio reaches Web Audio in Chrome only while a media element also plays it.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker, Rust or CMake.

# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phase 2, tools, is starting.** Phase 1 is built: server, web app, desktop app, Local/Remote switch and
all model providers. Phase 0 is closed with three tests parked (see `docs/product.md`). No remote
repository yet.

Desktop app: build the web app, then `pnpm desktop`.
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
- `packages/llm`, other engines: `CodexCliEngine` (real Codex answered status and model list; replies only
  against a stand-in, because Codex is signed out), `AnthropicApiEngine` and `OpenAiApiEngine` for OpenAI,
  Gemini, OpenRouter and local servers (stand-ins only, no real keys used).
- `packages/desktop`: starts the server, hands the key to the page, switches to the owner's own server.
  Driven for real on Windows with throwaway data, including a real Claude reply. Not run: macOS, a real
  HTTPS server, the crash and port-in-use dialogs.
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

1. Phase 2, in this order: policy gate, approvals and audit log; tool loop in the engines; MCP over HTTPS
   and from the stdio allowlist; OpenAPI import; schedules; browser; code runner; connectors; diagnostics.
2. Done means: no outside change happens without approval, shown by tests of the refusals.

Not tested yet: a real phone, a screen reader, and restoring a backup from the settings screen.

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

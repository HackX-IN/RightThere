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
- `pnpm check` passes on Windows: 51 tests. The Phase 0 tests had a quick code review; `packages/llm` and
  the hooks have not. No full security review yet.
- `packages/llm`: `ClaudeCliEngine` streams replies from the real Claude Code on the owner's plan. Error
  cases (usage limit, refused plan, signed out) were only tested with `test/fake-claude.mjs`.
- `spikes/`: all Phase 0 tests are written. Results are in the risk table in `docs/product.md`.

| Command, run in `spikes/` | State                                              |
| ------------------------- | -------------------------------------------------- |
| `pnpm claude`             | Passed with the real service                       |
| `pnpm meeting:loopback`   | Passed, stand-in meeting page                      |
| `pnpm miniapp:check`      | Passed, desktop Chrome and a fake microphone       |
| `pnpm meeting:join`       | Never run. Google Meet's button names are assumed. |
| `pnpm miniapp`            | Never run with Telegram or a phone                 |
| `pnpm speech`             | Never run. Model settings are unproven.            |

## Next

1. When the owner has filled in `.env`, run `meeting:join` and `miniapp` with them.
2. When the owner allows the downloads, unpack the models into `spikes/local-speech/models/` and run
   `speech`.
3. Try Codex through `codex app-server` once it is installed.
4. Record results in `docs/product.md` and `docs/decisions.md`, then ask to start Phase 1.
5. In Phase 1, build the email removal described in `docs/security.md`.

## Waiting on the owner

- In `.env`, typed by them: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USER_ID`, `MINIAPP_PUBLIC_URL` and
  `MEET_URL`. The public URL needs a tunnel such as Tailscale Funnel; none is installed.
- Permission to download two speech models from the sherpa-onnx GitHub releases: Kokoro int8 (103 MB)
  and Parakeet v3 int8 (488 MB).
- Codex CLI installed and signed in.
- Whether to put the repo on GitHub, and whether it is public or private.
- Whether Composio should be offered later as an optional connector.

## Watch out

- Remote audio reaches Web Audio in Chrome only while a media element also plays it.
- sherpa-onnx-node 2.0.4 marks Kokoro's espeak data folder as ignored, so the GPL-3.0 concern may be
  gone. Check the shipped files before release. The older model may also need a lexicon file.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker, Rust or CMake.

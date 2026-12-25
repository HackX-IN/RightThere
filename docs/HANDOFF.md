# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** What is left needs the owner, a phone, a Mac or a real server. There is no
remote repository and nothing is published.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`.

## Proven, and how

- **Checks:** `pnpm check` passes on Windows. CI has never run because it needs a GitHub repository. macOS has never run.
- **Packaged Windows app, driven for real** with throwaway data: first run, a bot, settings, zoom,
  hiding to the tray, second start, quitting, and a call with a recorded voice, the real speech model
  and real Claude Code. Not tried: the installer itself, start at login, notifications.
- **Claude Code:** real replies, handover, memory, artifact, hard kill (`packages/server/test/live.ts`).
- **Bots' browser and code sandbox** (decision 15): real Chrome and the real internet, on Windows
  (`browser-live.ts`). The code sandbox has no automated test. The shared Linux computer of Phase 6 is
  not built.
- **Meetings:** real Chrome on a stand-in Meet page (`meeting-live.ts`). Never a real meeting.
- **Stand-ins only:** Telegram, replies from Codex, Anthropic API, OpenAI, Gemini, OpenRouter and local
  servers, ElevenLabs and Gemini voices, every connected app (MCP).
- **Hosting:** the server started on Windows in the layout the image would have. Docker, Caddy and a real
  server were never run.
- **Screens:** compared with OpenMausBot (decision 18) in dark, light and phone sizes.
- **Reviews:** a code review of Phases 2 to 4; its findings are fixed and most have tests.
  `security-review` needs a remote and has not run.

## Next

1. Do the owner's tests below together and fix what they show.
2. Then follow `docs/release.md`.

## Waiting on the owner

- **Telegram:** connect a bot in Settings, Telegram. Then test a chat, an approval and a call from a
  phone. A call needs an https address, see `docs/hosting.md`.
- **Meeting:** add a Google Meet link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`. The app still needs an `.icns` icon.
- **Installer:** run it once on Windows, then try start at login and notifications. It is unsigned.
- **Codex:** `codex login`, then a chat with a Codex model.
- **Decide:** GitHub, public or private; Composio later or not.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`.
- The packaged app must keep `asar: false`: the speech engine cannot load from an archive.
- pnpm refuses packages younger than a day. Do not let it add `minimumReleaseAgeExclude`; pin an older
  version instead.
- If Telegram does not say whether a message arrived, it may be sent twice to the owner's own chat.
- Gemini Live is not used for calls. It would go around the bot's own model and its approvals.
- Remote audio reaches Web Audio in Chrome only while a media element also plays it.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker.

# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.
The build of 25 December 2026, 13:42, is installed on the owner's PC, with their data kept.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Checks on Windows:** 489 unit tests, 42 browser journeys, types and lint pass. CI results: not looked at.
- **Packaged app, throwaway data, stand-in model:** first run, a camera photo (made-up camera) sent to the
  model, a rich reply, "Always ask", every settings page, the browser in the panel. First screen after 2.4 s.
  Earlier build: hiding to the tray and a real Windows notification; its click was only simulated.
- **Installed app:** after the update every count of the data is the same and Telegram is connected. Idle
  memory 351 MB, installed size 409 MB. Uninstalling and a restart with start at login: not tried.
- **Claude Code:** real chat, memory and web search in the installed app before this update. From source it
  read a made-up photo and PDF, and `@path` in a message opened no local file.
- **Live work panel, bots' browser, code sandbox:** real Chrome and real sites. No real sign-in was tried.
  The list of a native drop-down is not in the picture; the arrow keys work.
- **Meetings:** real Chrome on stand-in Meet and Teams pages. Never a real meeting.
- **Listening along:** speech played on the computer was written down; the microphone was a stand-in.
- **App control:** the real Windows Calculator. The macOS helper `apps-mac.js` has never run.
- **Telegram:** in the installed app, one real message from the owner got a real reply, recorded as sent.
  Approvals, files and calls over Telegram: stand-ins only.
- **Stand-ins only:** Codex, Anthropic API, OpenAI, Gemini, OpenRouter, real local
  servers, ElevenLabs and Gemini voices, every connected app (MCP), Activepieces.
- **Not tried:** paste and drag-and-drop of files, real models writing charts, a voice call.
- **Hosting:** CI builds the Docker image. Caddy and a real server were never run.
- **macOS:** only the automated tests. The app window has never been opened there.

## Next

1. Do the owner's tests below and fix what they show.
2. Then `docs/release.md`: Windows and Mac together, signing at that time, repository public last.
   Before that: the commits carry the owner's private email address, so decide whether to rewrite them.
3. Ideas, not promised: an end date for schedules, loading only the older messages of a long chat, the
   model menu in the header on phones.

## Waiting on the owner

- **Telegram:** the chat works. Ask it for something that needs approval, then answer with the buttons.
  A call needs an https address, see `docs/hosting.md`.
- **A call** with a bot, and **a sign-in** to a site in the panel.
- **Meeting:** add a Google Meet and a Teams link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`.
- **Codex:** `codex login`, then a chat with a Codex model.
- `~/.rightthere-before-update` is the copy of the data made before the update; the owner may delete it.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`.
- The packaged app must keep `asar: false`: the speech engine cannot load from an archive.
- pnpm refuses packages younger than a day. Do not let it add `minimumReleaseAgeExclude`; pin an older
  version instead.
- `strictExecutionOrder` in `packages/web/vite.config.ts` must stay: the shared files load each other in
  a circle, and without it the page stays blank.
- React removes a closed dialog at once. `packages/web/src/lib/leave.ts` lets it fade out.
- Claude Code's list of models comes from its undocumented `initialize` answer. If that changes, the
  app falls back to Sonnet, Haiku and Opus.
- If Telegram does not say whether a message arrived, it may be sent twice to the owner's own chat.
- Remote audio reaches Web Audio in Chrome only while a media element also plays it.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker.

# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Checks:** `pnpm check` (396 tests) and `pnpm e2e` (35 journeys in a real browser) pass on Windows.
  CI ran on Windows, macOS and Ubuntu.
- **Sweep of the app with made-up data:** a script clicked the controls of every screen (about 820
  clicks, wide and 375 px), axe looked at them in dark and light, and a chat with 2,000 messages among
  100 chats stayed quick (a chat opens in about 0.5 s). The desktop window coming back after its
  page process crashed was tried with a small stand-in app, not in RightThere itself.
- **Installer on the owner's PC:** installs, makes its Start menu entry, starts, shows the first run.
  Installing over an older copy keeps the bots. Uninstalling was not tried.
- **Packaged app with throwaway data:** the first run with a local stand-in model, a chat, hiding to the
  tray, and a real Windows notification while hidden. Start at login writes and removes its Windows
  entry; no restart was tried. The click on a notification was simulated, not made on the real one.
  Windows itself reports the sidebar button as clickable and the empty header as the drag area.
- **Claude Code in the installed app:** signed in; a real chat with a right answer, memory, and a web search with
  its source (one try failed first, see the note on closed browsers in `browser.ts`).
- **Claude Code from source:** real replies, handover, memory, artifact, hard kill (`packages/server/test/live.ts`),
  before the last change of the prompts. The list of models comes from the real program.
- **Live work panel:** real Chrome shown in the panel; address, clicks, typing and scrolling on the real
  Wikipedia, in light and dark. Known limit: the list of a native drop-down is not in the picture, the
  arrow keys work. No sign-in to a real site was tried.
- **Bots' browser and code sandbox:** real Chrome and the real internet, on Windows (`browser-live.ts`).
- **Meetings:** real Chrome on stand-in Meet and Teams pages (`meeting-live.ts`). Never a real meeting.
- **Listening along (Zoom and others):** speech played on the computer was written down. The microphone
  was a stand-in.
- **App control:** the real Windows Calculator (`apps-live.ts calculator`). The macOS helper
  `apps-mac.js` has never run.
- **Stand-ins only:** Telegram, Codex, Anthropic API, OpenAI, Gemini, OpenRouter, real local servers,
  ElevenLabs and Gemini voices, every connected app (MCP), Activepieces.
- **Hosting:** CI builds the Docker image. Caddy and a real server were never run.
- **macOS:** only the automated tests. The app window has never been opened there.

## Next

1. Do the owner's tests below and fix what they show.
2. Then `docs/release.md`: Windows and Mac together, signing at that time, repository public last.
   Before that: the commits carry the owner's private email address, so decide whether to rewrite them.
3. Ideas, not promised: an end date for schedules, loading only the older messages of a long chat.

## Waiting on the owner

- **A call** with a bot, now that Claude Code is signed in.
- **Telegram:** a bot is connected, but nobody is allowed to use it yet. Write to it from the phone, then
  Settings, Telegram, Allow. Then test a chat and an approval. A call needs an https address, see
  `docs/hosting.md`.
- **Meeting:** add a Google Meet and a Teams link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`.
- **Codex:** `codex login`, then a chat with a Codex model.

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

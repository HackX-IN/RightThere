# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.
The build of 25 December 2026, evening, is installed on the owner's PC, with their data kept.
Newest in it: 16 more apps connected through their own MCP address, tool lookup for large apps, every tool
explained, drawn avatars, voice messages, nine more abilities for the bots' browser, a tree for grouped chats.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Checks on Windows:** 515 unit tests and all 50 browser journeys pass. CI results: not looked at.
- **Packaged app, throwaway data, stand-in model:** first run, a camera photo (made-up camera) sent to the
  model, a rich reply, "Always ask", every settings page, the browser in the panel. First screen after 2.4 s.
- **Installed app, by hand with Haiku:** search, follow and unfolding a part of a real page with the live
  panel; the ClickUp page with its 84 tools; Pip found a ClickUp tool with `find_tools` and did not run it;
  Pip knows after a restart that it searched the web (`messages.steps`). Before: one-click Google Drive, the
  connect card, a schedule approval that was denied. Not read: anything in Gmail or Drive.
- **Voice messages:** the real speech model wrote down 45 s of computer speech in 3.7 s without losing a word.
  Recording, sending and playing: only with a made-up microphone, never with a real one.
- **Bots' browser:** `node packages/server/test/browser-live-more.ts` passes on real sites (tabs, keys, lists,
  scrolling, hovering, folds, long pages). A bot cannot upload, download or read a PDF page yet.
- **New apps in the catalogue:** their addresses answer and accept a sign-in from any app. No sign-in was tried
  except ClickUp, by the owner. "Read without asking" on ClickUp was not pressed.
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
  servers, ElevenLabs and Gemini voices, the other connected apps (MCP), Activepieces.
- **Not tried:** paste and drag-and-drop of files, real models writing charts.
- **Hosting:** CI builds the Docker image. Caddy and a real server were never run.
- **macOS:** only the automated tests. The app window has never been opened there.

## Next

1. Decide at release whether RightThere registers its own client at Google, Slack, GitHub, HubSpot and Asana.
   They accept no unknown apps, so Google goes through the owner's Claude until then (decisions 28 to 32).
2. Then `docs/release.md`: Windows and Mac together, signing at that time, repository public last.
   Before that: the commits carry the owner's private email address, so decide whether to rewrite them.
3. Ideas, not promised: an end date for schedules, loading only the older messages of a long chat, the
   model menu in the header on phones.

## Waiting on the owner

- **Telegram:** the chat works. Ask it for something that needs approval, then answer with the buttons.
  A call needs an https address, see `docs/hosting.md`.
- **Google Calendar:** it refused access; reconnect it in Claude with every permission on.
- **Notion:** its sign-in was not finished; press Connect again.
- **Google Drive** was connected for Pip as a test and is still on; keep or remove it.
- **A sign-in** to a site in the panel. Voice calls are hidden until Settings, Voice turns them on.
- **Meeting:** add a Google Meet and a Teams link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`.
- **Codex:** `codex login`, then a chat with a Codex model.
- `~/.rightthere-before-update`, `-2`, `-3` and `-4` are copies of the data from before updates; the owner may
  delete them.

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

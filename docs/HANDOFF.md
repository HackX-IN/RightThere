# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.
The build of 25 December 2026, 17:25, is installed on the owner's PC, with their data kept.
Newest in it: regenerate and edit-and-resend, a last day for repeating schedules, the owner's mascot as
the app icon only, a loader with a bot in it, one row of message actions, approval cards that say what is
at stake, and no card for an action that cannot work.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Checks on Windows:** 521 unit tests and all 51 browser journeys pass. CI results: not looked at.
- **Packaged app, throwaway data, stand-in model:** run before the logo and the approval changes.
- **Installed app with Haiku:** code, chart, Python, document, memory, group handover, a real page, a
  skill followed, listening along to computer speech (every sentence right, notes written), and, with
  Calculator: list windows, read, and one click, each allowed once on the owner's request to test it.
- **Weak with Haiku:** after an approval it sometimes excuses earlier messages or says it will do the next
  step and does not. The prompt was changed once; seen again after that.
- **Not tried:** ClickUp with an approval, Telegram from the phone, a real Meet or Teams, the real
  microphone (a recording stayed silent here, and the app said so).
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
- **Meetings:** real Chrome on stand-in Meet and Teams pages. Never a real meeting. One bot at a time:
  `meetings.ts` refuses a second.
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

0. Test Calculator access is still on: Settings, Connectors, Programs. Switch it off with the owner.
1. Asked for, not built: several bots in one meeting. Needs one browser guest per bot, a rule for who
   speaks, and no bot hearing itself. The owner has to admit them in a real Meet.
2. Decide at release whether RightThere registers its own client at Google, Slack, GitHub, HubSpot and Asana.
   They accept no unknown apps, so Google goes through the owner's Claude until then (decisions 28 to 32).
3. Then `docs/release.md`: Windows and Mac together, signing at that time, repository public last.
   Before that: the commits carry the owner's private email address, so decide whether to rewrite them.
4. Ideas, not promised: an end date for schedules, loading only the older messages of a long chat, the
   model menu in the header on phones.

## Waiting on the owner

- **Test bots:** Byte, Tempo, the group "Launch team" and the skill "Explain simply" were added while testing;
  keep or delete them.
- **ClickUp:** ask Pip something about it and press Allow once, or "Read without asking".
- **Telegram:** the chat works. Ask it for something that needs approval, then answer with the buttons.
  A call needs an https address, see `docs/hosting.md`.
- **Google Calendar:** it refused access; reconnect it in Claude with every permission on.
- **Notion:** its sign-in was not finished; press Connect again.
- **Google Drive** was connected for Pip as a test and is still on; keep or remove it.
- **A sign-in** to a site in the panel. Voice calls are hidden until Settings, Voice turns them on.
- **Meeting:** add a Google Meet and a Teams link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`.
- **Codex:** `codex login`, then a chat with a Codex model.
- `~/.rightthere-before-update`, `-2` to `-9` are copies of the data from before updates; the owner may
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

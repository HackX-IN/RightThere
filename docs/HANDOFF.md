# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
Voice calls were removed on 26 December 2026 (decision 43). The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.
**The features are frozen for the first release** (decision 37): from here only fixes and refinement.
`v0.1.0-rc.4` is installed on the owner's PC, with their data kept. It asks before every use of a
program (decision 38) instead of keeping a list, and may open one by its Start menu name. The owner does the remaining testing.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Meeting accounts (decision 49):** one sign-in for Google Meet and one for ClickUp, under Settings,
  Meetings. The ClickUp one is new, so it needs signing in once. Not yet used in a real call.
- **Several accounts per app (decision 50):** "Add account" on a connected app; a Google client is entered
  once. Unit tests only. Not tried with a real second account. Uncommitted.

- **The bot's video in Meet** shows its colour, two eyes, its name and "AI assistant". Built, unit tests pass,
  installed. Not seen in a real call.
- **ClickUp, 26 December:** a SyncUp link asks for a ClickUp sign-in, signed out and with the bot's Google
  account alike. It needs a ClickUp account for the bot, invited to the workspace. Not offered.
  Later the bot's account was invited as a guest to a private channel, **Bot test**. It joined a SyncUp
  there (button "Join SyncUp" in the lobby), sent video and sound, and ClickUp's captions named the speaker
  and wrote out its test sentence. Hearing another person is untested.
- **ClickUp in the app (decision 48):** a real SyncUp from the installed app, 26 December: Pip joined with
  its face, the owner spoke, Pip answered and answered a follow-up, and it left by itself once alone. The chat
  notice did not post in that call; it now targets the thread's "Reply..." box, which posted from a test
  script but has not been seen from the app. The bot's ClickUp profile still has its account
  name; the owner should rename it to say it is an AI assistant.
- **Zoom, 26 December:** one guest join from the web client got in. The next, minutes later and the same
  way, was refused with "Automated bots aren't allowed to join this meeting". Zoom is not offered: its
  refusal is explicit, and signing in or disguising the browser to get past it is not done.

- **Only Google Meet (decision 47).** Waits 90 s for a lost connection and presses Rejoin once, joins a
  breakout room when asked, notices an expired bot sign-in, and the desktop app keeps the PC awake while a bot
  is in a meeting. None of these has been seen in a real call. Zoom and ClickUp need a real link to try.

- **Leaving and endings (26 December):** Leave had closed the bot's browser before pressing the meeting's
  button, which left a ghost. Now it presses it, then leaves the page. It also leaves 90 s after it is alone,
  notices being removed, unmutes before speaking and turns captions back on. The Leave button offers "Leave,
  and I take over". Follow-up questions need no name for 45 s. Tests only; none of this seen in a real call.
  Untried: breakout rooms, a lost network, a sleeping PC.

- **Real Google Meet, 26 December:** with a spare Google account the bot got in, and what it said was heard.
  Meet's sound stays silent in the automated browser, so the bot reads Meet's captions, with speaker names;
  one run read the host's words. A spoken answer to a question in a real meeting is not yet confirmed.
  Captions are set to English, so Hindi and Tamil are untried. Meeting notes now go to the chat the bot was
  sent from. Measure sound and captions with `node packages/server/test/meet-probe.ts <link>`.

- **Installed 26 December (decision 46):** a meeting link pasted in a chat sends the bot,
  with a brief the owner approves; it then answers to the owner's name from the brief, its instructions and
  memory. Google Meet needs the bot's own Google account, signed in under Settings, Meetings. **That sign-in
  and a real join are untried.** Settings no longer adds meetings; "Listen to a meeting" is in the + menu
  until a bot has really attended one. New bot dialog, tooltips and meeting message redrawn. Unit tests and
  48 journeys pass. Phase 6 not started.

- **Installed 26 December:** group panel with numbers, members and a model for each, a card
  on bot pictures in group chats, initials in the sidebar, and one "Add a meeting" form: Teams links join as
  a guest, everything else opens for the owner and the bot listens. Meet is no longer offered as a guest join.
  Screens and tests only; listening along with a real meeting through the new form is untried.
- **Asked, not built:** a meeting brief (speaks for the owner from what they write) and speaking into Meet
  through a virtual microphone.

- **Installed 26 December:** large browser view buttons and `Ctrl+3`, `Ctrl+Shift+D` and a
  tooltip worked with real clicks. New Provider, Model and Effort card (effort is a slider), model list asked
  again when opened and every five minutes, all Codex pages read, sidebar footer no longer overlaps, tooltips
  on icon buttons, more shortcuts, plainer Meet refusal. The light-mode pointer needs the owner's eyes.
  `Ctrl+Shift+L` is held by another program on the owner's PC.

- **The owner's own tests, 26 December:** Telegram with an approval, real microphone notes and a voice
  message, ClickUp with an approval, Google Calendar reconnected, Notion sign-in, one Codex chat, paste and
  drag-and-drop. Failed: a real Google Meet, buttons in the large browser view, the pointer in light mode.
- **Real Google Meet, 26 December:** an ordinary signed-out Chrome is offered "Continue as guest"; the bot's
  browser gets "You can't join this video call" at once. Google checks for programs, and we do not disguise
  ours. Stand-in Meet and Teams pages pass with real Chrome and the speech model. A real Teams is untried.

- **Installed app, 26 December, Haiku:** on Auto, opening an address asked and typing into a search box ran
  alone. The new card, "Past activity", "Close Calculator" and, in Character Map, open, list, read, type and
  close all worked. A minimized window showed bots nothing, and notices said "wants to windows"; both are
  fixed and installed. Calendar "isn't connected" was still repeated in an old chat.

- **Auto permission (decision 45):** unit tests with a stand-in model cover running,
  refusing and errors. Never tried with a real app that changes something. Not in the installed app.

- **New look of the approval card and the note-taking bar (26 December):** looked at on
  preview screens, dark and light, wide and phone. Not in the installed app.

- **Card, quit and close (26 December, from source):** "Past activity" in a browser journey; the quit
  warning in the real desktop app on throwaway data, both buttons; closing on the real Windows Calculator,
  where the window that was already open stayed. "Close" and the step number on made-up data only.
  The Mac close has never run.

- **Checks on Windows:** lint, types, 548 unit tests and 48 browser journeys pass. CI results: not looked at.
- **After the owner's test run of 25 December, tests and preview screens only:** a fixed line after
  Deny or a timeout; one more turn when a bot says it asked and did not; terminals and the like refused without a
  popup; "Turn on" on a connect card; risk line for programs and schedules; "Expires in"; build number in About.
- **Voice and hearing (decision 44), installed app, 26 December:** both models downloaded from Settings,
  checksums passed, a sample played, and listening along wrote down made-up English and Hindi speech
  correctly and made notes. Nobody has judged the sound. Tamil hearing, Tamil by a paid voice and a real
  meeting are untested.
- **Packaged app, throwaway data, stand-in model:** passes on the frozen state. First screen after 2.4 s,
  about 800 MB of memory with the panel browser open.
- **Review:** two read-only reviews of the day's changes; their findings are fixed.
- **Installed app with Haiku:** code, chart, Python, document, memory, group handover, a real page, a
  skill, listening along to computer speech, a greeting. Calculator was read and clicked before programs
  changed to asking each time; not tried since.
- **After approvals, real Haiku** (`node packages/server/test/approval-live.ts`, uses the plan): three of three
  finished a four-press task, no step twice, no "go" from the owner. Before the fix one run pressed a key 14
  times. Opening a program has unit tests and was listed on the owner's PC, never launched.
- **Not tried:** ClickUp with an approval, Telegram from the phone, a real Meet or Teams, the real
  microphone (it recorded silence here, and the app said so).
- **New in rc.4, tests and stand-ins only, never with a real model or service:** text, Word and Excel
  attachments (no real Office-made file), the bot library, PDF text (the packaged worker read one made-up
  PDF), browser download and upload, idle browser close, the update check, document editing, three bots in a
  meeting, "Allow for this task". None of the new screens was looked at in the installed app.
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

- **Now:** try leaving and a follow-up question in a real Meet. Mac testing is 27 December.

0. Still open from the product review: real-service tests (the owner does them), Mac, signing (needs a paid
   certificate), and publishing the repository, without which the update check finds nothing.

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
- **Google Calendar:** it refused access; reconnect it in Claude with every permission on.
- **Notion:** its sign-in was not finished; press Connect again.
- **Google Drive** was connected for Pip as a test and is still on; keep or remove it.
- **A sign-in** to a site in the panel.
- **Meeting:** add a Google Meet and a Teams link in Settings, Meetings, and let the bot in.
- **Mac:** `pnpm check`, `pnpm desktop`, then `pnpm package`.
- **Codex:** `codex login`, then a chat with a Codex model. WinGet leaves it off the PATH on this PC, as
  `codex-x86_64-pc-windows-msvc.exe` in its package folder under `%LOCALAPPDATA%\Microsoft\WinGet\Packages`.
- `~/.rightthere-before-update`, `-2` to `-18` are copies of the data from before updates; the owner may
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

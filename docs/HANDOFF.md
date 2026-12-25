# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built.** Phase 6 (a virtual computer for bots) waits until the owner asks.
The code is in a **private** repository: https://github.com/HackX-IN/RightThere. Nothing is released.
The build of 25 December 2026, 15:12 (commit 0972057), is installed on the owner's PC, with their data kept.
Not committed: `packages/web/src/settings/activity.tsx` writes actions in plain words. Types and lint pass.

- Desktop app from source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
- Windows installer: `pnpm package`, result in `packages/desktop/dist/installer`. Unsigned.
- Screens with made-up data, no plan used: `node packages/server/test/preview.ts 8799`
  (`--empty` shows the first run).

## Proven, and how

- **Checks on Windows:** 507 unit tests pass. All 47 browser journeys passed before the last small edits
  (search names, step names); after them only the 11 of `shell.e2e.ts` ran again. CI results: not looked at.
- **Packaged app, throwaway data, stand-in model:** first run, a camera photo (made-up camera) sent to the
  model, a rich reply, "Always ask", every settings page, the browser in the panel. First screen after 2.4 s.
  Earlier build: hiding to the tray and a real Windows notification; its click was only simulated.
- **Installed app, by hand with Haiku:** one-click Google Drive (through the owner's Claude), the connect card
  in a chat, web search with the live panel, a table and code, a schedule approval that was denied, search,
  grouped chats, the call block. The owner connected Gmail and ClickUp; ClickUp signs in by itself (MCP).
  Not read: anything in Gmail or Drive. Data counts were the same after the update.
- **Tools remembered per reply** (`messages.steps`): a unit test only. Pip had wrongly said it never checked the
  web; the real chat that should confirm the fix was interrupted.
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

The owner asked for this list on 25 December. None of it is started; they were asked whether to go on.

1. More apps connected directly through their own MCP address instead of through Claude. Check each service's
   documents, then `packages/server/src/app-catalog.ts`. Decisions 28 to 32 say why Google goes through Claude.
   Also: each tool explained in full with a capital, and the odd padding on a connected app
   (`packages/web/src/settings/tools.tsx`); tree lines and icons for grouped chats (`shell/sidebar.tsx`);
   an avatar picker with DiceBear (check the licence of each style); voice messages in the chat box;
   the bots' browser: add what is missing and test it on real sites (`packages/server/src/browser.ts`).
   Then all checks, commit, installer, install, and test in the app. The screen has to be asked for again.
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
- `~/.rightthere-before-update`, `-2` and `-3` are copies of the data from before updates; the owner may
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

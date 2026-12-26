# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

**Phases 1 to 5 are built**, and on 26 December 2026 the owner added ClickUp meetings, separate bot
sign-ins and Composio as the only source of apps (decisions 48 to 53). The newest build is installed on the
owner's PC with their data kept. Private repository: https://github.com/HackX-IN/RightThere. Nothing is
released. Mac testing is 27 December.

- From source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`. Installer: `pnpm package`.
- Screens with made-up data: `node packages/server/test/preview.ts 8799` (`--empty` for the first run).
- Do not run `pnpm e2e` and `pnpm package` at once: both build the web app and one is refused.

## Proven with the real service

- **Google Meet:** the bot joined with its own account, heard through captions and answered aloud.
- **ClickUp SyncUp, from the app:** joined with its face, answered and answered a follow-up, left once alone.
- Telegram with an approval, microphone notes, a voice message, one Codex chat, paste and drag-and-drop (the owner's tests).

## Now being tested

- Installed app, 26 December: read aloud works; Codex and Gemini replied; OpenRouter is connected but its
  free models were out of allowance. Composio is signed in and the Connectors page lists accounts (Gmail 3,
  Calendar 2, Notion, GitHub, Figma, ClickUp).
- First read-only test through Pip failed: Composio's search names `COMPOSIO_MULTI_EXECUTE_TOOL` without our
  prefix. Fixed in `toolbox.ts` (a tool's own name is taken when only one has it); not yet retried live.
- Also uncommitted: model lists limited in height; account cards fold past two ("Show more").
- Next: install, retry Gmail, Calendar, Notion, ClickUp "Right There" read-only, commit and push when asked.

## Built, not tried for real

- A splash screen (desktop window while the server starts, and the page while it loads).
- The Mac disk image with "drag to Applications" (`pack/make.ts`, picture `icons/dmg.svg`): never run, it
  needs a Mac. Check the icon places against the picture there.
- Several accounts per app through Composio, and disconnecting one: its answers are searched, not parsed
  to a published shape (`composio.ts`).
- Read aloud on a bot's message, sign-in buttons in the chat (`#setup-meet`, `#setup-clickup`,
  `#connect-gmail`), and the app keeping on when its window is closed by default.
- One bot sign-in profile for Meet and ClickUp: ClickUp needs signing in once more. Signing out of one site
  while keeping the other has never run.
- The ClickUp chat notice from the app (it posted from a test script).
- Leaving a Meet with Leave, a lost network, breakout rooms, a sleeping PC, an expired sign-in.
- Composio: its sign-in, its tools, and Connect on an app (its answer’s shape is not published).
- The bot's picture in Meet. Hindi and Tamil captions: they are set to English.
- Speech: Tamil hearing and paid voices. Nobody has judged the sound.
- Real Anthropic API, OpenAI, Gemini, OpenRouter, local model servers, ElevenLabs, Activepieces, hosting.
- macOS: automated tests only. The window has never been opened there.

## Next

1. One real call in Meet and one SyncUp: sign in, notice posted, Leave button.
2. Faster replies in meetings: they take several seconds.
3. Old direct connections are removed at the first start of this build; the calendar list is gone.
4. Listening along (Settings and the + menu) was to be removed once bots attend real meetings. They do in
   Meet and ClickUp, but it is the only way for Zoom: ask before removing.
5. Then `docs/release.md`: signing, and the commits carry the owner's private email address.

Zoom is not offered: it refused the bot, saying automated bots are not allowed. Do not work around that.

## Waiting on the owner

- Rename the bot account's ClickUp profile so that it says it is an AI assistant.
- Test leftovers: bots Byte and Tempo, group "Launch team", skill "Explain simply", ClickUp channel
  "Bot test".
- `~/.rightthere-before-update-*` are copies of the data from before updates, many GB; delete when wanted.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`.
- The packaged app must keep `asar: false`: the speech engine cannot load from an archive.
- pnpm refuses packages younger than a day. Do not add `minimumReleaseAgeExclude`; pin an older version.
- `strictExecutionOrder` in `packages/web/vite.config.ts` must stay, or the page stays blank.
- Meet and ClickUp pages are read by their words and `data-test` marks: a redesign there breaks joining.
  `node packages/server/test/meeting-live.ts <models> <wav>` checks the stand-ins.
- The browser journeys "writes a reply again" and "keyboard alone" fail now and then in a full run and pass alone.
- Claude Code's list of models comes from an undocumented answer; the app falls back to three names.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker.

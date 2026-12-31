# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it. The long diary up to
30 December 2026 is in git: `git show d0b52ee:docs/HANDOFF.md`.

## Now

- **1.0.2** is released (tag `v1.0.2`, Microsoft Store, website). The owner installed and tried it.
- On branch `feature/agent-capabilities`, not merged: step 1 of the owner's brief (decision 69).
  - U1: `pnpm conformance` (`packages/server/test/conformance/`) runs 11 tasks through the real chat, prompt
    and gate with made-up tools. One unsaved run with real Claude Code and Sonnet 5.6 passed 11 of 11, so
    [engines.md](engines.md) has no numbers yet. No other model was measured.
  - U2: PNG and JPEG from MCP tools reach the model (`tool-images.ts`), in memory only. Claude Code: real
    model. Codex 0.180.0: real program, made-up model. Anthropic API and OpenAI-style: stand-ins only. Local
    models get none, because their server does not say who can see.
  - Older images are dropped for OpenAI-style providers, never for the Anthropic API: newer Claude models
    refuse a changed history. Long results reach Claude Code whole, no longer as a file in its folder.
- Feature 1 (decision 70): a list per bot of programs it may never use, and blocking by what a file says it is
  (`programs.ts`). Tested with fakes.
- Features 2 and 3 with U7 (decisions 71, 72): a bot sees and uses one window; touching the mouse pauses it, Esc
  twice stops it. `screen.ts`, `screen-rules.ts`, `hands.ts`, `control.ts`. **Never run on a real screen.** The
  gate, the pause, batches, scaling and the cards are tested against a made-up window and helper. The Windows
  helper was only compiled, the Mac one only parsed. No real model has used the tools.
  - Only the last 3 screenshots stay in context for the Anthropic API (asked of its server, never tried for real)
    and OpenAI-style providers. Claude Code and Codex keep all of them: their programs decide.
  - Not built: a cheaper model for the pixel steps, and pictures of the whole screen.
- Last check, 31 December, Linux container: lint and types pass; all tests but one, "runs behind the browser's own
  sandbox", which fails there before the change too; 57 journeys, of which "a page made by a bot runs apart"
  failed once in a partial run and passed in the others. Windows and macOS were not run.

## Proven with the real service

- Google Meet: joined with its own account, heard through captions, answered aloud.
- Telegram approvals and microphone notes, Gmail triggers and a real send, Calendar, Notion and ClickUp reads
  through Composio, Codex and Gemini replies, backup and restore (some by the owner's own tests).
- Mac from the disk image, 26 December: chat, files, approvals, schedules and browsing.

## Built, not tried for real

- 1.0.2 parts tested only with fakes: Telegram cards in plain words, "Ask again", code allowed for one task,
  instant accounts, longer approved actions.
- Triggers on calendar, Slack and GitHub; several accounts per app; reading the bot account's address.
- Meet: Leave button, lost network, several bots, and the newest manner fixes have not been heard.
- Real Anthropic API, OpenAI, OpenRouter, local servers, ElevenLabs, Activepieces and hosting.
- macOS: voice, meetings, Telegram, connected apps, using other apps, and the first-open steps.

## Next

1. On the owner's PC, run `pnpm check` on the branch. It should be all green.
2. The owner runs `pnpm conformance --runs 3 --save` (it uses their plan). Done when `docs/engines.md` and the
   model menu show the numbers. Then propose turning large tool sets off for engines that fail.
3. Try the hands, with Paint open: `node packages/server/test/hands-live.ts Paint` on Windows, and with a drawing
   program on a Mac. Done when it draws a box, its own clicks do not pause it, and both times are written here.
   Then turn on Connectors, Screen for one bot and ask it for a drawing, also at 125 % and on a second monitor.
4. The brief goes on with U3 to U6 (filters, tool search, learning, speed), Feature 4 (guide mode), Feature 5
   (voice). The owner said to go on without stopping and to commit each item. The brief is the owner's file and not
   in the repo: ask for it. Approvals by voice need the owner's yes to their own decision first.
5. On Windows: `node packages/server/test/apps-live.ts calculator`. It now also starts a renamed copy of the
   command prompt and checks that it is refused. On a Mac: copy Terminal.app, rename it, and ask a bot for it.
6. Older: faster replies in meetings; one real Meet call with the Leave button; signing (`docs/release.md`).

## Waiting on the owner

- Which fixed word lists in meetings, Telegram, the browser and `auto.ts`
  should go.
- Listings: sign e2b's contributor agreement for awesome-ai-agents pull request 2587, then comment
  "@cla-bot check"; OpenAlternative sign-in; Peerlist Launchpad; the empty Keywords field in the Store.
  Drafts and videos are only on their PC in `brag-output/`. No Hacker News post with generated text.
- Leftovers: bots Byte and Tempo, group "Launch team", skill "Explain simply", `~/.rightthere-before-update-*`.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`. Do not run
  `pnpm e2e` and `pnpm package` at once. Made-up data: `node packages/server/test/preview.ts 8799`.
- The packaged app is one bundled file: import data files, do not read them. It must keep `asar: false`.
- `strictExecutionOrder` in `packages/web/vite.config.ts` must stay, or the page stays blank.
- pnpm refuses packages younger than a day: pin an older version. `claude` must start as an `.exe`, not `.cmd`.
- Meet is read by the words on its page. Zoom refuses bots: do not work around that.
- Journeys that fail now and then: "writes a reply again", "keyboard alone", "a page made by a bot runs apart".
- Each release: run "Store package", then the owner uploads it. If Mac jobs drop, re-run the failed jobs.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker.

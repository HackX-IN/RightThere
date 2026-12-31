# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append. Old diary: `git show d0b52ee:docs/HANDOFF.md`.

## Now

- **1.0.2** is released (tag `v1.0.2`, Store, website) and tried by the owner.
- Branch `feature/agent-capabilities`, pushed, not merged: the owner's brief of 30 December (decisions 69 to 79).
  Every feature is built. Not ready to release: nothing of it ran on a real Windows PC or Mac.
- Still open from the brief: fewer tools for models that handle many badly. It needs the results of Next 2.
- Left out: a cheaper model for the steps on the screen, starting Claude Code ahead of time, and reading aloud the
  replies after a handover (only the first bot is heard). "Not now" and the wake word wait, as the brief says.

| Part                                                          | Where                                                         | How it was tried                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| Tool tests per model, images from tools                       | `test/conformance/`, `tool-images.ts`                         | 11 of 11 with real Claude Code; others with stand-ins           |
| One window with mouse and keyboard                            | `screen.ts`, `hands.ts`, `control.ts`                         | Made-up window. **Never on a real screen**                      |
| Forbidden programs, owner's rules, server questions, learning | `programs.ts`, `owner-rules.ts`, `questions.ts`, `learned.ts` | Fakes, scripted replies                                         |
| Speed: lookups side by side, `read_more`                      | `toolbox.ts`, `speed.ts`                                      | Made-up tools: three 400 ms lookups 1202 to 401 ms              |
| Pointing at things                                            | `guide.ts` in server and desktop                              | Real Electron on Linux                                          |
| Talking                                                       | `aloud.ts`, `web/src/voice/talk*.ts`, `desktop/src/talk.ts`   | Real Electron on Linux and Chrome, made-up microphone and words |
| Approving by voice                                            | `voice-tiers.ts`, `voice-approvals.ts`, `talk.ts`             | Real Chrome, made-up microphone, voice and words                |

- Not tried: real speech and voice models, a loudspeaker next to the microphone, giving the keyboard back on
  Windows and macOS, and approving in the desktop talk window. The whole desktop app does not start in the Linux
  container (no keyring), so its wiring in `main.ts` is only type-checked.
- Last check, 31 December, Linux container: lint and types pass, 1049 of 1050 tests ("runs behind the browser's own
  sandbox" fails there, also before this work), 63 of 63 journeys in two halves.

## Proven with the real service

- Google Meet: joined with its own account, heard through captions, answered aloud.
- Telegram approvals and notes, Gmail triggers and a send, Calendar, Notion and ClickUp reads through Composio, Codex
  and Gemini replies, backup and restore. Mac, 26 December: chat, files, approvals, schedules and browsing.

## Built, not tried for real

- Telegram cards in plain words, "Ask again", code allowed for one task, instant accounts, longer approved actions;
  triggers on calendar, Slack and GitHub; several accounts per app; reading the bot account's address.
- Meet: Leave button, lost network, several bots, newest manner fixes.
- Real Anthropic API, OpenAI, OpenRouter, local servers, ElevenLabs, Activepieces, hosting. macOS: voice, meetings, Telegram, connected apps, using other apps, and the first-open steps.

## Next

1. On the owner's PC, on the branch: `pnpm check` and `pnpm e2e`. Then Settings, Voice: download both models, choose
   keys, and talk from another program in English and Hindi. Done when that program has the keyboard back, "stop" ends
   a task, and the bot does not cut itself short (else raise `LOUD` in `talk.ts`). With Approve by voice on "Also
   sending", ask for an email to themselves: "yes" sends nothing, "send it" sends one (words in `voice-tiers.ts`).
2. The owner runs `pnpm conformance --runs 3 --save` (their plan). Then propose fewer tools for engines that fail.
3. On Windows: `node packages/server/test/hands-live.ts Paint` and `node packages/server/test/apps-live.ts calculator`,
   then the screen tools and "where is the Save button?", also at 125 % and on a second monitor.
4. Fix what breaks, then merge when the owner says so. After that, voice approvals: say the name of a thing that is given only as a code, so that such deletes need no click.
5. Older: faster replies in meetings; one real Meet call with the Leave button; signing (`docs/release.md`).

## Waiting on the owner

- Which fixed word lists in meetings, Telegram, the browser and `auto.ts` should go.
- Listings: sign e2b's contributor agreement for awesome-ai-agents pull request 2587, then comment
  "@cla-bot check"; OpenAlternative sign-in; Peerlist Launchpad; the empty Keywords field in the Store.
  Drafts and videos are only on their PC in `brag-output/`. No Hacker News post with generated text.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`. Do not run
  `pnpm e2e` and `pnpm package` at once. Made-up data: `node packages/server/test/preview.ts 8799`.
- The packaged app is one bundled file: import data files, do not read them. Keep `asar: false`, and
  `strictExecutionOrder` in `packages/web/vite.config.ts`, or the page stays blank.
- pnpm refuses packages younger than a day: pin an older version. `claude` must start as an `.exe`, not `.cmd`.
- Meet is read by the words on its page. Zoom refuses bots: do not work around that. Journeys that fail now and then: "writes a reply again", "keyboard alone", "a page made by a bot runs apart".
- Each release: run "Store package", then the owner uploads it. The owner's PC: Windows 11, Ryzen 5 5600GT, no Docker.

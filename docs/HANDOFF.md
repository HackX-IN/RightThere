# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append. Old diary: `git show d0b52ee:docs/HANDOFF.md`.

## Now

- **1.0.2** is released (tag `v1.0.2`, Store, website) and tried by the owner.
- Branch `feature/agent-capabilities`, not merged: the owner's brief of 30 December (decisions 69 to 88). Every
  feature is built. The work of 31 December is committed, not pushed. The owner's PC runs a test build that also calls
  itself 1.0.2 and lacks the last fixes (local models, effort, hearing English).
- New on 31 December: a lighter model for steps on the screen (81), tests decide which models may see it (80), a
  model decides what means "stop" and names chats (82), the talk bubble (83), what a real PC showed (84).
- Faster talking, local models and the screen (85 to 88): words are sent at once and can be taken back, models start
  while the owner speaks, a local server reads the chat ahead, each action on the screen returns a picture.

## Tried on the owner's Windows PC, 31 December

| What                                   | How                                                                                          | Result                                                                                                                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Tools per model, 3 runs each           | `pnpm conformance` on the owner's plans                                                      | Sonnet 5.6 and Haiku 5.5: 33 of 33. GPT-6-Luna: 29 of 33                                                                                   |
| Talking                                | Installed build, real speech and voice models, real Claude; recordings as microphone         | Heard, sent, answered aloud; the bubble stays above other programs. Cut short and "stop": tried in the app started from the code           |
| Speed of talking                       | Keys released to first sound: installed build with real Claude Sonnet, before the last fixes | About 1.9 s, was 5.6 s; the first after a pause 3.5 s. With least effort Haiku's first word came after 0.8 s instead of 1.5 s              |
| ElevenLabs                             | The owner's key, through the app: list of voices and three samples                           | Works, about 1.3 s for two sentences                                                                                                       |
| Local models                           | Ollama 0.40 in `D:\Ollama` (`start.cmd`), 16k of room, `pnpm conformance`, one run           | qwen3.5:4b 6 of 11 and slow; it followed an order in a mail, which the approval stops. Smaller ones did worse. Not saved to the model menu |
| Bot draws in Paint                     | Installed build, real Sonnet                                                                 | Rectangle and exact diagonal; it no longer asks for pictures                                                                               |
| Approving by voice                     | The same                                                                                     | "Yes" opened Paint, only after the action was read out in full                                                                             |
| Hindi                                  | The same                                                                                     | A whole question was heard and answered aloud in Hindi; "रुको" alone was not heard                                                          |
| Mouse in Paint                         | `test/hands-live.ts`                                                                         | Drew; stopped 10 ms after another program moved the mouse                                                                                  |
| Pointing                               | Real chat, real Paint                                                                        | Box around the right button                                                                                                                |
| A bot that draws by itself             | Installed build, real chat, real Paint                                                       | Drew a rectangle and twelve lines; Esc twice stopped forty more at once                                                                    |
| Programs, browser, approvals, meetings | `apps-live`, `browser-live`, `approval-live`, `meeting-live` (stand-in page) in `test/`      | Pass                                                                                                                                       |
| Manners                                | `test/behaviour-live.ts`, 4 runs, Sonnet and Haiku                                           | 80 of 80, after bots learned that the buttons are Allow and Deny                                                                           |
| All settings pages                     | Light and dark, 900 px                                                                       | No errors, nothing cut off                                                                                                                 |

Earlier, with the real service: Google Meet, Telegram, Gmail, Calendar, Notion and ClickUp through Composio, Codex and
Gemini replies, backup and restore. Mac, 26 December: chat, files, approvals, schedules and browsing.

## Not tried for real

- A person at a real microphone next to a loudspeaker. All of the new work on macOS. 125 % scaling, a second monitor.
- A password box in a newer Windows program such as Paint: the part is now found, but none was at hand.
- Telegram cards in plain words, "Ask again", instant accounts; triggers on calendar, Slack and GitHub; several
  accounts per app. Meet: Leave button, lost network, several bots.
- Real Anthropic API, OpenAI, OpenRouter, LM Studio, Activepieces, hosting. ElevenLabs in a whole conversation.

## Next

1. The owner decides: a press on a picture inside a named button, such as the shapes in Paint, asks again although the
   task is allowed, because the picture itself has no name (`pressNeedsCard` in `screen-rules.ts`). Then try 125 %.
2. In the installed app, the owner sets the keys in Settings, Voice, and talks with their own voice from another program, in English and Hindi. If the bot cuts itself short, raise
   `LOUD` in `packages/web/src/voice/talk.ts`.
3. The same on the Mac: talk, mouse, take over. `front` in `hands-mac.js` has never run.
4. Time talking again in a new installed build. Push and merge when the owner says so. Then a new version number and `docs/release.md`.
5. Older: faster replies in meetings; signing.

## Waiting on the owner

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

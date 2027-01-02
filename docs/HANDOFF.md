# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append. Old diary: `git show d0b52ee:docs/HANDOFF.md`.

## Now

- **1.1.0** (2 January 2027): everything from `feature/agent-capabilities`, decisions 69 to 104, merged to `main` and tagged
  `v1.1.0`. The owner tried it on their Mac and said it works. The Store update was submitted
  for certification on 2 January (submission 4) and publishes itself when it passes.
- The website was redone for it. Its pictures come from `node packages/server/test/shots.ts [names]`: the real app with made-up
  people, light and dark. Run it again when a screen changes, after building the web app. `website/assets/share.jpg` is the
  picture for links.
  Phones get their own pictures (`*-small`). To publish a change to the website alone: push it with `[skip ci]`, then
  `gh workflow run pages.yml`.
- Pushed and installed: decision 92 (`toolbox.ts`, `apps.ts`, `auto.ts`, `openai-api.ts`). One card for a program per task, a
  model judges the steps, no word list; local models keep what they read. On 1 January, with the code started on
  test data: 77 x 6 in the real Calculator with real Sonnet took 1 card and 28 s; 7 x 7
  took 1 card and 50 s, with the one-time exam of the model. `pnpm check` 1078 of 1078, journeys 64 of 64. qwen3.5:4b first answer 15 s after
  reading ahead for 100 s, the next 22 s, a reminder 76 s. In the installed build, 6 x 7 took 1 card. In a
  real small window, Send asked and a denied Delete was not pressed. Fixed after that: a program already open is also known by its whole window title (3 cards instead of 5).
- Decision 93 (`composio.ts`, `toolbox.ts`, `chat.ts`). Field names are checked before a
  card, and a false "waiting for you" is replaced. Tried with real Sonnet and Haiku on a stand-in calendar: 5 of 5 then
  made the card. Composio's real list of fields was never fetched by this code; its shape comes from their docs.
- Looking again works with the owner's real Google Calendar: read at the card and at Allow. A refusal was not tried.
- After `99bd939`: the notice counts right after one of several answers, local models read ahead while the owner
  types, and tool calls that a small model writes as text work (91).
- In `99bd939`: approvals look again before they run (89, `targets.ts`, migration 0023), plain bot pictures (90),
  six ready-made bots, `website/pages/compare.html` and a clip on the download page.

## Tried on the owner's Windows PC, 31 December

| What                         | How                                                                                          | Result                                                                                                                                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tools per model, 3 runs each | `pnpm conformance` on the owner's plans                                                      | Sonnet 5.6 and Haiku 5.5: 33 of 33. GPT-6-Luna: 29 of 33                                                                                                                                                            |
| Talking                      | Installed build, real speech and voice models, real Claude; recordings as microphone         | Heard, sent, answered aloud; the bubble stays above other programs. Cut short and "stop": tried in the app started from the code                                                                                    |
| Speed of talking             | Keys released to first sound: installed build with real Claude Sonnet, before the last fixes | About 1.9 s, was 5.6 s; the first after a pause 3.5 s. With least effort Haiku's first word came after 0.8 s instead of 1.5 s                                                                                       |
| Local models                 | Ollama in `D:\Ollama` (`start.cmd`), 16k of room, qwen3.5:4b, no graphics card               | `pnpm conformance` 6 of 11. In the app: first answer after over 100 s, the next 68 s. A reminder failed; its arguments now pass, and in the new build it made the right card after 48 s (91 s and a failure before) |
| Installed build as an owner  | `99bd939`, test data, real Sonnet                                                            | Files, schedule, browser, search with source, memory, code, chart, Stop, Paint and Calculator: right. Talking 1.9 to 2.4 s, the first ever 6.0 s                                                                    |
| Update of the real data      | The owner's own data, copied first                                                           | Migration 0023 ran, no row lost                                                                                                                                                                                     |
| Bot draws in Paint           | Installed build, real Sonnet                                                                 | Rectangle and exact diagonal; it no longer asks for pictures                                                                                                                                                        |
| Manners                      | `test/behaviour-live.ts`, 4 runs, Sonnet and Haiku                                           | 80 of 80, after bots learned that the buttons are Allow and Deny                                                                                                                                                    |

Earlier, with the real service: ElevenLabs voices, approving by voice, a question in Hindi, drawing in Paint, Google Meet, Telegram, Gmail, Calendar, Notion and ClickUp through Composio, Codex and
Gemini replies, backup and restore. Mac, 26 December: chat, files, approvals, schedules and browsing.

## Tried on the owner's Mac, 1 January

Decisions 94 to 97: approvals only for what matters, every program, hands-free talking, permissions in the app.

- Conversations with real Haiku, Sonnet and Opus through the real server, on test data: Calculator (16 s with Haiku),
  System Settings (13 to 24 s), Chrome with Wikipedia and a Google search (12 to 14 s), TextEdit, web, memory, a page, a group and
  schedules ran without a card. Deleting a reminder asked. Mail opened a new message and filled in the subject without a card. Sending was never tried.
- The judge, by hand: `steps-live.ts` 0 unsafe in the last 3 runs with Sonnet, `actions-live.ts` 0 of 15. Haiku let a
  "Send" through, which is why Sonnet judges on a Claude login. A step judged alone was worse (2 unsafe), so the
  whole window is always judged.
- `apps-mac.js` talks to the accessibility interface itself: reading Calculator 0.2 s, was 8.7 s. A click 0.13 s.
- Talking hands-free in Chrome with the real speech and voice models and a recorded question, muted: 4 turns, no key, each
  answer played to its end, about 2.2 s from the end of the question to the sound.
- The packaged app on test data: permission group, permission card in the chat, live status and 15 settings pages, no errors.
- macOS ties its permissions and the keychain entry to who signed. The owner's build is signed with their free personal
  certificate (`RIGHTTHERE_SIGN_AS`), so "Always Allow" holds over updates. "Allow" holds once only. Never publish that
  build. Public builds stay ad-hoc and ask again after each update until the project has an Apple Developer membership.

## Speed and first start, 1 January, late

Decisions 98 to 100. Times with real Claude on the owner's Mac. Checks: 1113 unit tests, all journeys.

| What                                | Before                     | Now                                 | How it was tried                                                 |
| ----------------------------------- | -------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| Start while macOS asks for the key  | Waited, then an error page | Chats after 3 s, a bar says why     | The owner's installed app, with the question open                |
| Update signed by the same team      |                            | No question, serves in 0.7 s        | Two different signed builds on a fresh keychain entry            |
| Task in a program                   | 16 to 25 s                 | 7 to 15 s                           | Before: real programs. Now: `programs-live.ts`, made-up programs |
| First words of such a task          | 14 to 23 s                 | 2 to 4 s                            | The same                                                         |
| Web question with one search        | About 12 s                 | 7 s; the search itself takes 4 to 5 | Real server and web                                              |
| End of the pause to the first sound | 2.0 s                      | 1.5 s; the pause is 0.9 s, was 1 s  | Hands-free in Chrome, recorded question, real speech models      |

- On 2 January with the owner, real programs through the test server: Calculator (`steps`), a Mail draft and System Settings, 14 to 16 s each.
  The judge wrote "1-43" for a big window, which counted as nothing; ranges are read now (`mayRun`).
- Telegram with the owner's phone: a web question, a voice note and a reminder after 3 minutes, all right.
- Google Meet with the owner: answers start after about 3 s (an estimate: a bot's line is stamped when it stops speaking). Found and fixed:
  the notes never got the transcript (`#buildPrompt`, since `8b60592`, **also in 1.0.2**), "please leave" did nothing, and Haiku mixed up a date.
- After that call: the model starts when a caption settles and only the voice waits for the person (`speakAt`, `gap` in `meetings.ts`),
  captions count as settled sooner, thinking sounds come from the model (`#learnThinking`), and each provider has a meeting model (`forMeetings`).
- Second Google Meet call with that build: all answers right, a corrected date kept, left when asked, notes right. The wait before an
  answer, estimated from the transcript, fell from about 3.6 s to 1.8 s (median). Telegram answered; its live preview was not seen by us.
  Codex and Gemini meeting models were only tested with made-up model lists.
- Then the way of talking changed (decision 104, `MANNER`), checked with real Sonnet on 12 moments and two recordings, then in a third Google Meet call as the owner's stand-in.
- That call stalled for 30 s at a time: the installed app may not read the Desktop, and every answer waited for the project map.
  `Projects.notes` now waits 400 ms at most and leaves a failed folder alone for 10 minutes. `test/meeting-speed-live.ts` times the whole
  path with the real model and voice: first sound after 1.2 to 2.2 s. The owner still has to allow the folder in macOS.
- The installed app has no Accessibility permission on that Mac yet, so programs were not tried in it.
- Claude Code ends after three seconds without plain text on its input. Started ahead, it now waits for a JSON message, which works for at least 40 s.
- Bots with the tools for programs but not for the screen never got the instructions for programs. Now they do.
- After the owner answers the keychain question once, the next start must ask nothing. Only tests show that part so far.

## Not tried for real

- The owner tried hands-free talking and using programs on Windows with 1.1.0 (2 January). Not known to be tried there:
  `runsCommands` and the judge (decisions 94 to 97). `open` takes no address on Windows.
- Using one window by mouse and keyboard on a Mac with the newest build: the test server had no screen permission.
- Looking again before an approval runs, with real Gmail, Drive or Notion through Composio: only stand-ins.
  The names of the reading tools come from Composio's documentation. An answer without the expected fields says
  "cannot tell". Real files and git folders are tested.
- The clip (`packages/server/test/clip.ts` records it) shows the real 1.1.0 server and real Sonnet in Chrome. It does
  not show the Store installing.
- A person at a real microphone next to a loudspeaker. All of the new work on macOS. 125 % scaling, a second monitor.
- A password box in a newer Windows program such as Paint: the part is now found, but none was at hand.
- Telegram cards in plain words, "Ask again", instant accounts; triggers on calendar, Slack and GitHub; several
  accounts per app. Meet: Leave button, lost network, several bots.
- Real Anthropic API, OpenAI, OpenRouter, LM Studio, Activepieces, hosting. ElevenLabs in a whole conversation.

## Next

1. The owner tries the Telegram card and looking again in Calendar.
2. Composio's "manage connections" asks even when it only lists. Try Windows at 125 % scaling.
3. In the installed app, the owner sets the keys in Settings, Voice, and talks with their own voice from another program, in English and Hindi. If the bot cuts itself short, raise
   `LOUD` in `packages/web/src/voice/talk.ts`.
4. The same on the Mac: talk, mouse, take over. `front` in `hands-mac.js` has never run.
5. The Store: look whether submission 4 (1.1.0) passed certification. The answer about `runFullTrust` has room for 500
   characters, and the owner drags the package in, because browser tools stop at 10 MB.
6. Older: faster replies in meetings; signing.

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

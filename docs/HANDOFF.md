# Handoff

Snapshot of the work. Rewrite it with the `handoff` skill; do not append to it.

## Now

- 29 December, merged into main: reads run without asking unless a bot is set to Always ask (decision 67).
  The word lists for "said it asked or joined" are gone: the bot's model judges each finished reply with
  tools (`UNDONE_SYSTEM`), and after a decline or timeout the bot answers in its own words. Haiku got
  11 of 12 sample replies right; the miss gives one spare turn. Jet's failure (announced a Gmail search,
  never called it) did not reproduce in a stub. Rebuilt and installed 29 December. Tried once in the same chat: the check gave Jet a second turn, and Jet still called no tool. In a new chat (same Haiku, low) Jet ran the tool search with no prompt and asked which Gmail account, so the old chat's false replies were the likely cause. Fix: a bot with tools now reads, under each of its own replies that called none, the app's record saying so (`NO_CALL`). Replaying the old chat on Haiku with fake tools: a tool was called in 15 of 16 runs with it, 9 of 16 without. Reinstalled; not yet tried live in the old chat. Fixed
  wording and word lists remain in meetings, Telegram, the browser and `auto.ts`; the owner has not
  chosen which of those to change.

- 29 December, merged into main: Telegram messages use Telegram's own formatting (`telegram-format.ts`):
  approvals as a bold title and `name: value` lines instead of JSON, replies with bold, code and tables.
  Tested with the fake Telegram only, not seen in the real one.

- 28 December: the Mac app is signed ad-hoc over the whole bundle and the image carries a
  "READ ME - How to Open" (`pack/make.ts`, `scripts/build-dmg.sh`); the Installers workflow publishes the
  `.sha256` too and adds `docs/install-macos.md` to the release. Built and checked on the owner's Mac;
  the workflow has not run with this, and the first-open steps were not tried on a downloaded copy.
- 28 December: a Microsoft Store package is prepared (decision 66; `pack/msix.ts`, workflow "Store
  package"). The workflow built it, installed it and got an answer from the app on a Windows runner; its
  window has not been used on a Windows PC. The app is live in the
  Store (Store ID 9NLXNXJZN283) with version 1.0.2 since 30 December. The website and README link to it.
  A listing-only update with six screenshots, the product video with captions and a hero image was sent for
  certification on 30 December and publishes by itself when it passes (Microsoft says hours, up to 3 business
  days). Its files are in `brag-output/store/`. For each release: run "Store package", then start an update in Partner Center; the owner
  adds the file, which is too big for Claude to upload. The Store build has no update check of its own.
- **1.0.2** is the version (29 December), released by tag `v1.0.2`. The Installers workflow now takes
  an installer that the same commit already built, so run it by hand on main, then push the tag. CI
  skips changes of docs alone. The released 1.0.2 installer was installed on the owner's Windows PC on 30 December and its window opened; nothing in it was tried.
- From 1.0.0: The Mac app is signed ad-hoc and the image carries "READ ME - How to Open" (`pack/make.ts`, `scripts/build-dmg.sh`);
  the website downloads the installers directly. Not tried: the released installers on a clean PC or Mac.
- 28 December, GitHub rules: nobody can force-push or delete `main`. Everyone but the owner needs a pull
  request with the five CI checks passed, and cannot move or delete `v*` tags. Tests of any outside pull
  request wait for the owner's approval. There are no collaborators.
- GitHub sometimes has no free Mac runner and drops the Mac jobs after 15 minutes, which skips a release:
  use "Re-run failed jobs" on the run.
- 28 December: a bot joins Google Meet only. ClickUp SyncUps are taken out (decision 65); the
  code is in `0c59456`. ClickUp as a connected app stays.
- 28 December, pushed: a drop area for dragged files; one Google account for meetings (decision 62); triggers
  on calendar, Slack, GitHub, a page or feed and a folder (decision 63, `trigger-sources.ts`); ready workflows,
  a live flow and "Try it now" (decision 64). Pages and feeds were read from the real internet. **Not tried
  for real:** reading the account's address, and the calendar, Slack and GitHub look-ups, whose names come
  from Composio's docs. Mac not run.
- Product video, public on the owner's channel: https://youtu.be/z7MuLtzYVIQ. Four Shorts are scheduled,
  19:30 in India: 30 December, 1, 3 and 5 January. The older uploads with a sound
  fault are deleted. Community posts: a poll is live, two picture posts are scheduled for 31 December and
  2 January. Videos, posts and texts are only on the owner's PC (`brag-output/`, ignored by git).
- 28 December, 1.0 launch: posted on LinkedIn, X, Peerlist and Reddit (r/SideProject, r/AlphaAndBetaUsers,
  r/ClaudeAI; the owner posted those). Indie Hackers has a product page and three labelled AI comments; its
  launch post is still closed to new members. Product Hunt went live on 29 December and had 0 points
  on 30 December. The DEV article is published. 30 December: posted that the app is on the Microsoft Store, on
  LinkedIn and X. Open, for the owner: Peerlist Launchpad (identity check, ₹999). Not Hacker News: it forbids generated text. Texts: `brag-output/posts/launch-1.0.md`.
- 30 December, where to list the app next. Open: https://github.com/e2b-dev/awesome-ai-agents/pull/2587, which
  waits for the owner to sign e2b's contributor agreement and then comment "@cla-bot check"; that list has about
  1,600 open requests, so it may never be merged. Ready but not submitted: branch `add-rightthere` on the fork
  `HackX-IN/open-source-mac-os-apps`; that list wants at least 5 stars and the repo has 1. AlternativeTo:
  submitted 30 December, in its free queue of several thousand apps (status on its "My submissions" page; the
  $25 fast review was not bought). OpenClaw and Khoj are suggested as its
  alternatives and nothing is missing from the listing. Needs the owner's sign-in: OpenAlternative. Free and
  smaller: Changelog News, Fazier, Uneed (50 days' wait). Show HN only if the owner writes it. Not yet:
  awesome-windows (needs 50 stars; the repo has 1). The Store listing's Keywords field is empty; fill it after
  the current certification.
- Looked at and put off: a bot that talks in Zoom, Teams and Slack through the owner's own app. It needs a
  virtual microphone that users install themselves; listening works without one.
- 27 December: the repository is public. `v0.9.0` is released by the Installers workflow on its tag,
  and `website/` goes to GitHub Pages by the Website workflow. Not tried by me: the installers from
  that release on a clean PC, and the Mac `.dmg`.
- 27 December: website (six pages, Rakazo's layout with our own words, art and screenshots of
  made-up data) seen at 1280, 900 and 390 wide, light and dark. Safari and Firefox not tried. The
  repository's About box and private vulnerability reporting are set.
- 27 December: website phone layout is live (`e8a4a7f`): one header row, centred home headings, two app
  cards per row. 14 sizes checked in headless Chromium, not on a real phone.
- 27 December: product video in `brag-output/` (ignored by git, so only on the owner's PC): 69 s, 1080p60,
  `brag.mp4`. Voices from Google AI Studio's free playground, music CC BY 4.0 with its credit on the last
  frame. Rebuild: `node build/audio.mjs`, `node build/make.mjs`, then `npx hyperframes render` in
  `composition/`. Checked by frames and by transcribing the sound; nobody has listened to it yet. Not published.
- 27 December: Memory, Backup and Usage redesigned (chart with a tooltip and arrow keys), and long
  settings pages fade at the bottom. Seen in the preview, dark and light. Built from `42c897e` and
  installed on Windows (data counts unchanged, server answers); not looked at in the installed window.
- 27 December: release sweep by five reviewers. Fixed: a reply that had acted could run again after a
  restart or retry; outside tools named like `run_command` counted as looking; forwarded Telegram text
  counted as the owner's words; the meeting-notes reply had tools; a chart could blank the window; plus
  smaller trigger, schedule, backup and packaging fixes. From the open P0, P1 and high issues of
  OpenClaw, Rakazo and OpenMausBot: Codex started the owner's own MCP servers, outside the gate; a
  refused file blocked a chat; a restarted MCP server stayed broken; long tool results could overflow a
  model; a bad Telegram file held up later messages; a started-ahead CLI left its prompt in the temp
  folder. Unit tests and journeys pass on Windows. The Mac side of these changes is not run.
- Left open after the release: `pnpm audit` flags `image-size` and an old `esbuild`, both build tools
  only; Codex still reads the owner's global `AGENTS.md`; actions are pinned by tag; a retried Telegram
  reply is not sent again; Dependabot alerts are off; the installers are unsigned.
- 27 December, Windows: two fixes in `chat.ts`. A reply that had already asked got
  an extra turn (and a second answer) when the owner approved before it finished; "once you approve
  that step" with no card now gets the retry. Lint, types, 607 tests and 49 browser journeys pass, and the
  installed app has them (commit 4bbd7cc). `projects.test.ts` also runs without Windows Developer Mode.
- 27 December, Windows: installed 0.9.0, owner's data reset (backup `~/.rightthere-before-reset`),
  then five bots, three groups and a project set up and tried with real Claude, Codex, Gemini and
  Composio: chat, memory, read aloud, web research, code runner, schedule with approval, group
  handover, project question, calendar read, and a webhook trigger chain with a word filter and two
  bots (the test trigger was removed after). The owner reports having tested
  meetings, Telegram with voice notes, voice input and sound, Gmail triggers, file attachments, Vault,
  backup and restore, the Daily standup group and the live panel label themselves. They also report the Mac app as tested.
- 27 December, installed: triggers (decisions 54 and 55, `triggers.ts`, migrations 0014 and 0015,
  Settings > Triggers). The first version and its fixes are pushed; tried in the app with a webhook
  and with real Gmail. The step flow (condition, bots in turn) is pushed; no chain has run with real bots yet.
- 27 December, pushed: version 0.9.0 with a build time in Settings > About; Projects
  (decision 57, `projects.ts`, `project-map.ts`, migration 0016, Settings > Projects, or a folder path
  given in a chat); meeting manners
  (decision 58); contributing, code of conduct, changelog, issue forms and
  an Installers workflow that has never run. `pnpm package` on this Mac made the app and the `.dmg`.
- 27 December: meetings run without a window and show in the bot's browser panel;
  spoken answers start at the first finished sentence; a livelier manner; several bots leave a minute
  after nobody but them is left; Meet's waiting room is told apart from the call. One bot with the
  signed-in Google account was tried in a real Meet and worked. A second bot as a signed-out guest was
  turned away by that meeting, with its access set to Open too, and a bare test browser with a window and
  without one got the same page, so several bots and leaving when only
  bots are left are not tried for real.
- 27 December, committed; the latest meeting fixes are **not heard in a real meeting**: after the owner's test, a bot alone
  with one person answers without its name, keeps what is asked while it talks, waits for the end of
  a sentence, acknowledges after 1.5 s, talks shorter, moves its mouth in the picture, pronounces more
  words with 12 voice steps, and joins a link the owner gave without asking (decision 60).
- 27 December: in a real meeting a bot with a Gemini voice said nothing, because the failure was
  swallowed. A paid voice that fails or takes over 5 s now gives way to the local one, and the meeting
  says why. Not yet seen which of the two Gemini did.
- 27 December: with a local voice Jet did talk in a real Meet. It refused a general question and
  repeated a misheard word; the prompt was changed for both, not heard since.
- 27 December: replies wait less (mic check, filler line, pauses, a CLI started ahead). Meetings show
  no drawn face or bot name, and follow-ups go to Telegram. Neither is tried in a real meeting yet.
- 27 December: a bot makes a short sound after 0.7 s, gives up on an answer after 15 s and asks to
  hear it again. A CLI started ahead brought first words from 1.67 s to 1.39 s (one run, Haiku).
- 27 December: second real meeting went well (status, general question, notes taken). Then fixed:
  near-repeats answered twice, notes that denied what was promised in the call, silent Telegram
  failures. Whether the follow-up reached the owner's phone is not yet confirmed.
- 27 December: the owner heard hiccups, repeats, too many sounds and no stopping when talked over.
  Now: stops on interim captions, drops repeated caption ends, waits longer before answering, a
  thinking line at most once a minute, no split at commas, and the model has written steps and rules
  (`MANNER` in meetings.ts) with SKIP for what needs no answer; greetings, thanks and reactions are the
  model's own, and the only set line left is the one for a failed answer. Not heard in a meeting yet.
- 27 December, third real meeting: much better. Then: an answer not yet heard restarts when the same
  person goes on, and rules against narrating and over-asking. Not heard since.
- 27 December, fourth real meeting: Telegram follow-up recorded as sent. Then fixed: silence after a
  half-said task, a claimed cut-off, notes taking in the chat's history, no goodbye. Not heard since.
- 27 December: Telegram voice notes both ways (decision 56, `ogg-opus.ts`, `opusscript`), pushed.
  Tested against a made-up Telegram: send a real note from a phone.
- 27 December, on `main` and installed: the prompt now asks for designed html pages, not documents;
  ready skills "Landing page design" and "Product launch"; a bot's skills are listed by name and
  opened when a task fits once they pass 1,500 characters (was 8,000). Lint, types, 570 tests and
  47 browser journeys pass. Tried with the Launch bot on Haiku: a far better page.
- 27 December, on `main` and installed: a bot keeps what its own tools gave back (table
  `step_results`, migration 0013, never sent to the page), shown to it again as outside text. A
  changed message no longer leaves the old ones on screen (this was the flaky "writes a reply again"
  journey). Lint, types, 570 tests and 47 browser journeys pass. Windows untried.
- 27 December, on `main` and installed: on Auto the actions inside Composio run or ask by their own
  names (reads run, sends and deletes ask) and opening a page goes to the second model. Account
  picker card (`#account-gmail`: just once or always). Drafts are copyable cards. A bell and an
  optional spoken reminder. No pop-up card for ordinary replies. Spent one-time schedules show as
  Finished. All ten voices have names. Lint, types, 570 tests and 47 browser journeys pass.
- Tried in the installed app (Mac, muted): browser with live view, a real Gmail send, calendar and
  inbox reads on Auto, the picker's "Just once", reminders. Not heard: the bell and the voice.
  "Always" and Windows are untried. A group does not see one-to-one chats, on purpose.

**Phases 1 to 5 are built**, and on 26 December 2026 the owner added ClickUp meetings, separate bot
sign-ins and Composio as the only source of apps (decisions 48 to 53). The newest build is installed on the
owner's PC with their data kept. Public repository: https://github.com/HackX-IN/RightThere, release
`v0.9.0`, website https://hackx-in.github.io/RightThere/.

- From source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`. Installer: `pnpm package`.
- Screens with made-up data: `node packages/server/test/preview.ts 8799` (`--empty` for the first run).
- Do not run `pnpm e2e` and `pnpm package` at once: both build the web app and one is refused.

## Proven with the real service

- **Google Meet:** the bot joined with its own account, heard through captions and answered aloud.
- Telegram with an approval, microphone notes, a voice message, one Codex chat, paste and drag-and-drop (the owner's tests).

## Just proven, installed app, 26 December

- Through Pip, read-only: Gmail unread count, today's Calendar events, Notion page search, ClickUp
  workspace "Right There" (it has no spaces). All ran through Composio.
- A browser sign-in now renews by itself: it used to die when the first token expired, because the
  renewing provider had no return address (`sign-in.ts`, `sign-in.test.ts`).
- Also: read aloud; Codex and Gemini replied; OpenRouter's free models were out of allowance.

## Mac, tried 26 December

- From source and from the disk image build on an Apple silicon Mac: first run, chat, memory, Python,
  documents, reminders, approvals and browsing with a real Claude plan.
- Fixed on branch `fix/escape-approval-and-ui`: Esc on "Past activity" denied the request; a result
  approved after a schedule had written was never reported; Ctrl shortcuts took over text editing on
  a Mac; narrow windows put controls under the Mac window buttons; the menu bar was Electron's own.
- Second pass in the packaged app with real replies: chat, edit, regenerate, memory, groups, a skill,
  files (Word, Excel, CSV, PDF, photo, broken, too large), library, approvals, a timed schedule, browsing,
  Settings, and window sizes from 380 to 1280. Fixed: the bot took the owner's edit of a document for
  its own words (migration 0012); dialogs and the live work title lay under the Mac window buttons.
- View > Zoom Out stops at 90%, because the Mac window buttons do not shrink with the page.
- Folded sidebar and header without the app name, icons on settings rows, app cards say what each app
  is for, sign-ins show by themselves or on coming back to the window, more items under the Mac menu
  bar icon, and macOS is asked for camera and microphone before the page gets them. Nobody has seen
  the menu bar menu or the macOS permission questions yet.
- Windows was not run for these changes. Its branches were only simulated in a browser.

## Built, not tried for real

- A splash screen (desktop window while the server starts, and the page while it loads).
- The Mac disk image with "drag to Applications" (`pack/make.ts`, picture `icons/dmg.svg`): it builds
  and verifies, but nobody has looked at its window. Check the icon places against the picture there.
- Several accounts per app through Composio, and disconnecting one: its answers are searched, not parsed
  to a published shape (`composio.ts`).
- Read aloud on a bot's message, sign-in buttons in the chat (`#setup-meet`,
  `#connect-gmail`), and the app keeping on when its window is closed by default.
- The new triggers through Composio (calendar, Slack, GitHub) and adding the bot account in one window.
- Leaving a Meet with Leave, a lost network, breakout rooms, a sleeping PC, an expired sign-in.
- Composio: its sign-in, its tools, and Connect on an app (its answer’s shape is not published).
- The bot's picture in Meet. Hindi and Tamil captions: they are set to English.
- Speech: Tamil hearing and paid voices. Nobody has judged the sound.
- Real Anthropic API, OpenAI, Gemini, OpenRouter, local model servers, ElevenLabs, Activepieces, hosting.
- macOS: voice, meetings, connected apps, Telegram and using other apps.

## Next

- In 1.0.2: writing and design rules against generic AI output (see bot-prompts.md).
- In 1.0.2: longer time for approved actions, clearer tool errors, Composio results returned
  directly, earlier action results cut down. Not tried against the real Composio or a slow real server.
- In 1.0.2: faster Telegram cards, "Ask again", lapsed sign-in in Settings,
  working notes per chat (migration 0017), code allowed for one task (decision 68), no repeat cards
  after a decline, instant connected accounts, a live progress line. Card, "Ask again" and "Signed
  out" were seen in a browser test; the progress line, instant accounts and the new Telegram button
  only in tests. Nothing was run against real Composio, Gmail or Telegram.
- In 1.0.2, not installed: narrow-query and follow-up instructions, start and end of
  long step results kept, plain-words Telegram approvals. `pnpm check` passes; the new card was not seen
  in real Telegram. The ranked proposals are in [harness-plan.md](harness-plan.md).

1. One real call in Meet: sign in, notice posted, Leave button.
2. Faster replies in meetings: they take several seconds.
3. Old direct connections are removed at the first start of this build; the calendar list is gone.
4. Listening along (Settings and the + menu) was to be removed once bots attend real meetings. They do in
   Meet, but it is the only way for every other app: keep it.
5. Signing the installers (`docs/release.md`).

Zoom is not offered: it refused the bot, saying automated bots are not allowed. Do not work around that.

## Waiting on the owner

- Test leftovers: bots Byte and Tempo, group "Launch team", skill "Explain simply", ClickUp channel
  "Bot test".
- `~/.rightthere-before-update-*` are copies of the data from before updates, many GB; delete when wanted.

## Watch out

- After changing `packages/web`, build it again; the server only serves `packages/web/dist`.
- The packaged app must keep `asar: false`: the speech engine cannot load from an archive.
- pnpm refuses packages younger than a day. Do not add `minimumReleaseAgeExclude`; pin an older version.
- `strictExecutionOrder` in `packages/web/vite.config.ts` must stay, or the page stays blank.
- Meet is read by the words on its page: a redesign there breaks joining.
  `node packages/server/test/meeting-live.ts <models> <wav>` checks the stand-ins.
- The browser journeys "writes a reply again" and "keyboard alone" fail now and then in a full run and pass alone.
- Claude Code's list of models comes from an undocumented answer; the app falls back to three names.
- `claude` must be started as an `.exe`; `.cmd` shims are refused on purpose.
- The owner's PC: Windows 11, Ryzen 5 5600GT, 16 GB, no Docker.

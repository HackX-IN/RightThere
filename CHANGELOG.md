# Changes

The version is `X.Y.Z`. A new `X` may change how things work; `Y` adds, `Z` fixes.

## 1.1.0

Released on 2 January 2027.

- Fixed: a bot with a project could take half a minute to answer when macOS did not let the app read the folder. It now
  answers with what it knows, and Settings says what to allow.
- In meetings, bots talk like a relaxed colleague: everyday words, a reaction first, an opinion when asked, a calmer
  voice and a pause between sentences.
- In a meeting, a bot starts on its answer while it makes sure that you have finished, makes a short sound of its own
  when it has to think, and holds back while you go on talking.
- Telegram shows that a bot is thinking, and its reply while it is written.
- Fixed: the notes after a meeting were not written. The bot did not get to see what was said.
- A bot leaves a meeting when somebody there asks it to. In meetings, bots use
  Sonnet on a Claude login, Luna on Codex and Flash on Gemini, which are quick and careful. Other models stay as you chose.
- The app opens at once, also while your Mac asks for your password to read the saved keys. The app says why it
  asks, and after you answered, it does not ask again at the next start.
- Tasks in programs are faster: a bot works out the way, does many presses at once, and says within seconds what it starts with.
- A bot on Claude Haiku uses Sonnet while it works in a program, because Haiku mixed up windows.
- Searching the web, typed answers and spoken answers start sooner.
- Fewer approvals: a bot does what you ask, and asks you only before it sends, shares, deletes, pays, or changes
  access and security. New bots start this way, and bots on "My rules" were moved to it. You can change it per bot.
- Bots can use every program you name, Chrome and System Settings included. Only password managers and
  RightThere itself stay closed. In terminals and editors each change still asks.
- Talk hands-free: press your keys once, speak, and it goes on listening after each answer. An answer is no longer cut
  short by a noise.
- While a bot works you see what it is doing, for how long, and every step when you open it, in the chat and while talking.
- On a Mac, the app asks for the permissions it needs, under General and right in the chat, and shows which are on.
- Using programs on a Mac is much faster: reading a window takes a fifth of a second instead of nine.
- In a group, "Mia, find it. Leo, write it up." reaches both.
- On a Mac, a bot sees the names of buttons in programs such as Calculator, instead of "button" for each.
- No approval for what cannot work: wrong field names for a connected app go back to the bot first. A reply that
  only claimed to have asked you is replaced by one that does.
- Models on your own computer answer sooner: they read a chat when you open it and keep what they have read.
- An approval says how long ago the bot asked. For mail threads, calendar events, Drive files, Notion pages and
  files on your computer, RightThere looks again when you allow it. If something changed, or it cannot look, it
  does nothing and tells the bot.
- Bot pictures can be plain: the first letter of the name instead of a character, under General.
- A new bot starts from one of six ready-made ones, or from your own idea.
- Talk to your bots: choose keys under Voice and press them in any program. You see what was heard before it is
  sent, and the bot answers aloud while it writes. Say "stop" to end the task. Your voice stays on this computer and is not kept.
- Approve by voice: a bot reads out exactly what it is about to do, you hold the keys and say "send it". You
  choose under Voice how far this goes. At first it is only for small things such as opening a program.
- Ask "where is the Save button?" and a bot draws a box around it on your screen. It presses nothing, you can
  click right through it, and it goes after 12 seconds or when you press Esc.
- A bot can see and use one window with the mouse and keyboard, when nothing else can do the task. You
  allow each window, for one task or action by action. It is off until you turn it on under Connectors,
  Screen. Touch the mouse or keyboard to pause it; press Esc twice to stop it.
- Write a rule in your own words, such as "never email my landlord", under Connectors, Your rules. It can
  only forbid something or make a bot ask, and counts after you read and saved it.
- Cards, the work panel and Activity say in plain words what a tool is asked, so a wrong filter shows.
- Bots no longer count days themselves, and correct a wrong call once instead of trying again and again.
- With many connected tools, a bot finds the right one more often: it knows that "make" and "create" mean
  the same, and prefers what worked before.
- A connected service can ask you something while it works, such as which calendar to use. You answer on a
  card. RightThere never passes on a question for a password or a code.
- Works with servers of the newest MCP protocol.
- Fixed: a tool that ran but answered in an unexpected form was reported as "nothing was done".
- Local models: the chat is read while you type, so the answer starts sooner. A small model that writes part of a
  tool call as text is understood, and a wrong call is told which values are allowed.
- Fixed: after you answered one of several actions, the notice kept the old number.
- After a longer task, a bot can write down how it did it as a skill. You read, change and save it, or throw it
  away. When you correct how it follows a skill, it suggests a change.
- Bots with tools can search their earlier chats with you, and remember what fits your question first.
- After you allowed the same harmless action three times, you can stop a bot from asking for it.
- "What they learned" in Settings lists what bots remember, suggest and may do without asking.
- Faster: lookups run side by side, services connect when you open a chat, and long results no longer go to the
  model whole each time. Diagnostics has a Speed table that shows where the time of each reply went.
- Activity shows what you were shown and where you answered.
- A program that downloads itself needs a full version in `programs.json` before you can add it.
- Each bot can have a list of programs it may never look at or use, under Tools, Programs. Terminals,
  browsers and password managers are now recognized when their file was renamed, too.
- Bots see images that a connected tool gives back, when their model can see. Images are never saved.
- The model menu warns about a model that did badly in our tool tests. `pnpm conformance` runs them.
- Long tool results no longer end up as a file in the folder of Claude Code.

## 1.0.2

Released on 29 December 2026.

- Fewer approvals: code in a connected app can be allowed for one task, a declined action is not asked
  for again, and one that is already waiting gets no second card. An expired card has "Ask again".
- Telegram cards arrive at once with plain words, and are easier to read.
- A progress line names the step a bot is on. Connected apps show at once in Settings.
- Long tasks: bots keep working notes, see the end of long results, and approved actions get longer.
- A connector that signed you out says so. Replies are written with less filler.

## 1.0.1

Released on 29 December 2026.

- Searching and reading run without asking, unless a bot is set to "Always ask". Creating, changing,
  sending, deleting and paying ask as before.
- A bot that only says it is doing something is caught and gets a second turn, and it can see which of
  its earlier replies did nothing.
- After you decline a request, or it times out, the bot says so in its own words and a trigger's flow stops.
- Telegram approvals read as plain names and values, and replies show bold, code and tables.

## 1.0.0

The first official release, on 28 December 2026. It is 0.9.0 with these changes:

- The Mac app is signed ad-hoc as a whole, and the disk image says how to open it the first time.
- The website downloads the installers directly and shows the steps for a Mac.

## 0.9.0, beta

The first version meant for other people. Released on 27 December 2026. The
downloads were replaced on 28 December with these additions:

- Triggers also start on a calendar event that is near, a Slack message, a GitHub issue or pull
  request, a web page or feed that changes, and a new file in a folder.
- Meetings: the bots share one Google account, which you add once. Joining ClickUp SyncUps is taken
  out for now; a bot can still listen to one next to you.
- Triggers start from ready workflows, show each bot at work, and can be tried at once.
- Files dragged over the window show where they go, how many fit, and which bots get them.

From the start:

- Meetings: replies come sooner, the bot shows no drawn face or name, and follow-ups reach Telegram.
- Several bots with their own role, memory, skills, library, model and voice; group chats.
- Your own Claude Code or Codex sign-in, API keys, or a local model.
- Connectors, a browser for each bot, Python and JavaScript in a sandbox, programs on your computer.
- Sending, deleting, buying and publishing wait for your approval.
- Schedules, and triggers from new email or a webhook, drawn as a step flow.
- Projects: bots know the parts of a folder and what changed in it lately, added in Settings or from a
  chat.
- Telegram with approvals and voice notes.
- Meetings: a bot joins Google Meet, talks like a lively colleague, answers from the first
  sentence and writes the notes. One bot per meeting for now: Google Meet turns signed-out guest bots
  away.
- A meeting link you give a bot needs no second approval, also in a scheduled task.
- Desktop app for Windows and macOS, or your own server with Docker.
- Encrypted backup.

**Not yet proven:** hosting on a real server.

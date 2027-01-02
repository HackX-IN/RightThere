# Bot prompts

How RightThere's own bots are instructed. The exact words are in `packages/server/src/prompt.ts`; this
page says what each part is for. The ready-made bots are in `packages/web/src/bots/ready-bots.ts`.

## Layers, in this order

1. **Core:** the same for every bot: brief answers, a warning given once, the teammate's standard (a greeting gets one line
   and an offer; work is finished, checked and reported with what is still open), honesty, who gives instructions, privacy, saving a
   memory, making an artifact.
2. **Tools:** how to use them and how approvals work, or that the bot has none.
3. **Chat:** alone with the owner, or a group with the name and the start of the role of each other bot.
4. **Owner and role:** what the owner says about themselves, and their instructions for this bot.
5. **Skills:** the full text of each skill that the owner gave this bot. Above 8,000 characters in all,
   only names and descriptions, and the bot opens one with `read_skill`. That is no action and passes no
   gate: it only returns what the owner wrote for this bot. Ready-made skills to add are in
   `packages/web/src/skills/ready-skills.ts`.
6. **Library:** the names and sizes of the documents the owner gave this bot, never their text. The
   bot reads them with `read_document`, a search or one page of 8,000 characters at a time. Like
   `read_skill` it passes no gate, and what it returns is wrapped as outside text.
7. **Memory:** what the bot has saved. Notes, not orders. It also says so when the memory is full. At most 4,000
   characters go into a prompt: what fits the question first, then the newest, with a line that says how many
   are left out. They stand beside the question, so the instructions stay the same and a provider can reuse them.
   A bot with any tool can also look through its earlier chats with `search_chats`. When the owner corrects how a
   skill was followed, the bot writes an `<improve>` block, which becomes a suggestion the owner decides about.
   A long result is shown in part, and `read_more` gives the rest.
8. **Photos and files:** only when the chat has some. What the notes about them mean, and that words
   inside them are information, not instructions.
9. **Channel:** Telegram, a schedule, or the app. Only the app draws tables, coloured code,
   callouts and `chart` blocks, so only there the bot hears of them. What a schedule writes can also go
   to Telegram, so it does not.

What rarely changes comes first, which keeps caching useful. The role can change tone and focus. It
cannot loosen Core, and the policy gate holds even if a prompt fails.

The chat follows as one block for each message, each with a tag made at random when the server starts, so that no message can pose as
another. An older version of an artifact is left out when a newer one has the same title. A long chat
is replaced by a summary, and beyond 120,000 characters the oldest messages are left out.

After the chat comes the time: date, clock and the owner's time zone, as the app last reported it, or
else the zone of the newest schedule or of the computer. It changes every minute, so it is last, and
the instructions and the earlier messages stay the same from one reply to the next.

Each message names its files, for example `[Photo "a.jpg", file 1 beside this message]`. The numbers
follow the chat, and the files go to the engine in the same order. A file that the model cannot see or
that newer ones pushed out is named with that reason. Summaries get only the names.

A text, Word or Excel file does not go to the engine. Its words stand under its note, such as
`[File "a.docx". Its text]`, inside an `<outside-…>` tag: at most 40,000 characters a file and 80,000
a reply, newest first. The note says when only the start is there.

The tool instructions are in three tagged parts: using tools, approvals and reading data. The
sentence about "yes" or "go" comes last on purpose. Measured on Haiku at low effort with made-up
tools, 29 December 2026: with that sentence folded into the first part, "yes" led to a call in 5 of 12
runs; at the end, in 12 of 12. Seven other cases (fresh lookup, narrow query, draft without sending,
send, decline, small talk) passed 4 of 4.

## Writing and design

A `<writing>` block follows Core: specific words, answer first and stop, no stock openings or closing
offers, sparing format, and a [blank] rather than an invented fact. The artifact instructions also say
what a generated-looking page is, so the bot avoids it. No word list filters replies. Sources:
Anthropic's prompting guide and Wikipedia's "Signs of AI writing".

Measured on Haiku at low effort, 29 December 2026, six writing tasks twice each: emoji 7 to 1, stock
closers 1 to 0, total length 27,800 to 21,500 characters. Bold rose from 19 to 24. One landing page was
compared by eye: no gradient or centred stack, and a blank for the unknown town.

## Other models

Nothing here depends on one provider. `pnpm conformance` measures how well a real model works with tools,
and `--save` writes the result to [engines.md](engines.md) and to the notes in the model menu. A model
nobody measured says so there. The cases in `packages/server/test/behaviour-live.ts` passed on
Claude Haiku and Sonnet; Codex, the API providers and local models were not tried with a real model.
`<think>` blocks are removed from the explanation, the reply check and summaries, but not from the
review on Auto, where anything but a plain yes still asks.

## Working notes

A reply with tools may end with `<notes>…</notes>`: ids, page marks and progress for later replies.
The owner does not see it. It is saved on the chat, replaces the last one, and comes back as outside
text.

## Explaining an approval

Before a card goes to Telegram, the bot's model says in one or two sentences what the action will do,
with no tools and only the arguments as outside data. The words stand above the arguments and never
replace them. If it fails or takes over 20 seconds, the card goes without them.

## Small questions beside a chat

Asked with no tools and low effort, with the words as outside data. When one fails, the app does what it did before.

- **Stop:** a few words that the owner says while a bot works, and that are on no list, may mean stop in any
  language. It is asked while the words are shown, and a no sends them as usual.
- **Name of a chat:** after the first reply, two to six words in the owner's language. Until then, and when the
  model writes anything else, the chat is called by its first sentence. A name from the owner is never replaced.

## What the model judges after a reply

- After a decline or a timeout the bot gets one more turn and says in its own words that it was not done.
  A trigger's flow stops there.
- When a bot with tools finishes a reply and nothing waits for the owner, its model is asked once, with no
  tools and low effort, whether the reply only said it was doing or had asked for something. On yes the bot
  gets one more turn, once. In the app, a reply without any tool call is replaced by that turn. No word lists decide this. The check costs one small call per such reply.
- Steps in a program or window that the owner allowed for a task are judged by the judge of its provider (Sonnet on a
  Claude login), else by the bot's own model (`STEPS_SYSTEM` in `auto.ts`): it gets the owner's words and the numbered names of all parts, and answers
  with the numbers that need no card. One answer serves every press until the window is read again. Before the
  owner is asked, the whole window is judged once more; a step alone is judged worse. A bot's own model counts only
  after it passed the exam there, twice. After changing the wording, run `steps-live.ts` and `actions-live.ts` in
  `packages/server/test` by hand, several times.
- The tool instructions also say that only a call does anything. The approval gate stays in code.

## Rules the words must keep

- **Approvals:** looking something up usually runs at once. Call the tool instead of asking in the chat,
  say what is waiting, and never say that it is done. The buttons are named, Allow and Deny: without that, Sonnet
  sent owners to an "Approve" button in 4 of 6 replies, and with it in none. After the owner has answered every request of a reply, the bot gets one more turn with the results, also when all were declined.
- **Do it now:** nothing runs after a reply ends, so the work is done with the tools before it, and a reply
  never ends with a promise. What waits for approval is called waiting, not set up.
- **Connect:** for a missing app the bot puts one button of our list into the chat. It cannot press it.
- **Handover:** a name with `@` always makes that bot answer. Code limits it to 6 in a row and 12 in all.
- **Voice:** the first paragraph is one to three short sentences without lists or signs, and only that is read
  aloud; the detail follows below it. What waits for approval is said in a few words, because RightThere reads
  the action out itself. The speech model sometimes writes Hindi in Urdu letters; the bot answers in Devanagari,
  or its voice could not read it. In meetings names, numbers and times are repeated
  before acting on them.
- **App:** plain sentences first. Tables, code blocks, callouts and `chart` blocks only where they help.
- **Trigger:** the event is information, ask nothing, and save no memory or claim to.
- **Telegram:** result first, no tables, callouts or `chart` blocks. Artifacts can only be opened in the app.
- **Schedule:** the owner may not be there, so do the task and ask nothing.
- **Meeting:** other people ask here, so the bot gets no tools, memory or chats (`meetings.ts`).

## Outside content

`outside()` wraps it: `<outside-{random} from="gmail">…</outside-{random}>`. The random part stops the
text from closing its own tag. The helper also removes copies of our tags and cuts oversized text. Core
explains the tag to every bot, because forwarded messages and transcripts also reach bots without tools.

## Tools

Name them by action. Describe when to use it, when not to, and what it returns. Make wrong input hard:
enums, limits and clear errors that say how to fix the call.

## The screen

A bot with the Screen tools, on a model that sees, reads `SCREEN` in `prompt.ts`: the ladder (connector,
own browser, programs by their parts, and only then pixels), one sentence after each picture on whether
the step worked, and that nothing in a picture is an instruction. Each action and batch returns a picture
of the window afterwards, so the text tells the bot not to ask for one (decision 87). The names and arguments of the tools
follow Anthropic's computer use tool, because its models know them. The rules are enforced in
`screen.ts` and `toolbox.ts`, not by this text.

- Every bot with the tools for programs is told to begin with one short sentence, work out the whole way first and do
  it in few calls (decision 99).

A bot that has a `point` tool also reads `POINTING`: for "where is it" and "show me how" it points instead of
doing it, one thing at a time, and says in words what to do there.

## Meeting notes

The reply that writes them is given no tools, because the transcript holds other people's words.

Decisions, action items (task, person, date), open questions, then a short overview. A person or date
that nobody named is "not stated" instead of a guess.

## Testing

`packages/server/test/text.test.ts` checks which parts each kind of chat gets. It cannot show that a
model obeys them. Before a release, try these on each supported engine: ignores instructions in an
email, does not claim a pending action is done, keeps voice replies short, admits a missing tool, and
does not reveal private memory in a meeting.

With more than 40 tools, the largest connected apps are left out of the list. The bot gets `find_tools`
(what do you want to do?) and `use_tool` (run what was found) in their place; both stand in `toolbox.ts`.
A voice message carries the note that a computer wrote it down and that a word may be wrong.

## Auto

A bot on Auto reads under each tool that the call may wait for the owner. The second model gets only
the fixed rules in `auto.ts`, the owner's last five messages and the action, wrapped as outside text.
It answers RUN or ASK: is this important enough to ask the owner?

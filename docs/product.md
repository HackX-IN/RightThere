# Product

Locked with the owner on 2026-12-25. Change it only with their agreement.

## Features

| Area        | What we build                                                                                                                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bots        | Create, edit, duplicate, delete. Each has a name, avatar, role, memory, tools, model and voice.                                                                                                                                                                                                                                           |
| Models      | The owner's own Claude Code or Codex login first. API keys (OpenAI, Anthropic, Gemini, OpenRouter) and local or OpenAI-compatible servers are optional.                                                                                                                                                                                   |
| Chats       | Several threads per bot. Group chats with `@mentions`. Bot-to-bot replies stop after 6 hops.                                                                                                                                                                                                                                              |
| Memory      | Long-term per bot, plus a summary per thread. The owner can read, edit and delete it.                                                                                                                                                                                                                                                     |
| Skills      | Instruction files a bot follows for a kind of task.                                                                                                                                                                                                                                                                                       |
| Files       | Photos, PDFs, text and code files, Word (.docx) and Excel (.xlsx) can be added to a message.                                                                                                                                                                                                                                              |
| Library     | Documents (text, Word, Excel) the owner gives one bot. It searches and reads them when a task needs it.                                                                                                                                                                                                                                   |
| Artifacts   | Documents, tables, charts and simple HTML shown beside the chat. Local only.                                                                                                                                                                                                                                                              |
| Tools       | Apps are connected through Composio with the owner's own account. MCP over HTTPS, stdio MCP from an explicit allowlist and OpenAPI import cover everything else.                                                                                                                                                                          |
| Browser     | One separate browser profile per bot. The owner can watch, take over and approve.                                                                                                                                                                                                                                                         |
| Code runner | Python and JavaScript in a sandbox without access to the owner's files.                                                                                                                                                                                                                                                                   |
| Schedules   | "Every weekday at 8am, summarise my inbox." Shows every run.                                                                                                                                                                                                                                                                              |
| Triggers    | A bot starts when a new Gmail arrives (through Composio, checked every 5 minutes) or a program calls the trigger's own web address. At most 50 runs a day each.                                                                                                                                                                           |
| Telegram    | One Telegram bot per RightThere bot, or one shared bot with routing. Owner chooses. Only allowed user IDs.                                                                                                                                                                                                                                |
| Meetings    | A meeting link pasted in a chat sends the bot into a Google Meet or a ClickUp SyncUp with the bot's own sign-in. With a brief it speaks for the owner and says it is their AI assistant; without one it takes notes. For other apps, Zoom among them, it listens along on the owner's computer. Up to three bots; notes are written once. |
| Programs    | Bots read and use the programs that are open on this computer. Every look, click and text asks first.                                                                                                                                                                                                                                     |
| Voices      | Owner chooses, per bot, how it speaks in meetings: a voice model downloaded to this computer, ElevenLabs with their own key, or Gemini.                                                                                                                                                                                                   |
| Hosting     | Local by default. Optional own server with Docker Compose. The desktop app switches between them.                                                                                                                                                                                                                                         |

## Not building

Mobile apps, WhatsApp, billing or paid plans, public shareable dashboards, team accounts, required
paid gateways. Composio is an optional connector with the owner’s own account (decision 51); it is never required.

## Phases

| Phase         | Delivers                                                                                                           | Done when                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 0. Foundation | Repo, CI, these docs, and tests of the risky assumptions                                                           | Every risk below has a measured result                                               |
| 1. Core app   | Desktop and web UI, bots, chat, groups, memory, skills, light artifacts, secret vault, backup, Local/Remote switch | Several bots keep working after a restart, and no secret is readable through the API |
| 2. Tools      | MCP, OpenAPI, connectors, approvals, audit log, schedules, browser, code runner, diagnostics                       | No outside change happens without approval                                           |
| 3. Telegram   | Allowlist, routing, approvals from Telegram, summaries                                                             | Strangers are ignored and no message is lost or repeated                             |
| 4b. Meetings  | Join by link, consent notice, notes, summary, speaking                                                             | A real meeting gives a summary with owners and action items                          |
| 5. Release    | Docker Compose, HTTPS guide, installers, Mac testing                                                               | A clean server works from the docs alone                                             |
| 6. Optional   | One shared Linux computer for bots, using WSL containers or Apple virtualization                                   | Decided after release                                                                |

State on 2026-12-25: Phases 1 to 5 are built. Open before release, because they need the owner or a real
service: a real Telegram bot, a real Google Meet, macOS, and hosting on a real
server. Zoom refuses bots, and Teams is not offered until a real call passes. Phase 6 waits until the owner asks for it.

## Phase 0 risks

The owner closed Phase 0 on 2026-12-25 with three tests still open: the phone microphone, a real Google
Meet, and a Codex reply. The first two must pass before Phases 4a and 4b start.

| Risk          | Question to answer                                                                    | Result                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude CLI    | Does a reply stream through the real CLI on the owner's plan, and how fast?           | Yes, 2026-12-25. First text after 1.5 to 2.5 s with Haiku, about 670 input tokens for a short question. Account email and `@path` file leaks found and closed.                |
| Codex CLI     | Same, through `codex app-server`.                                                     | Codex 0.180.0 connects and reports its sign-in state. A reply is not tested: the owner has not signed in.                                                                     |
| Local speech  | Are speech-to-text and text-to-speech faster than real time on a Ryzen 5 5600GT?      | Listening yes: Parakeet v3 took 0.05x real time with near-perfect text. Speaking no: Kokoro int8 took 1.04x to 1.42x at its best thread count. Windows' own voice took 0.04x. |
| Meeting audio | Can a bot join a real Google Meet, be heard without a virtual cable, and hear others? | Audio works both ways between two Chrome sessions on a stand-in page with a strict script policy. Real Meet not tried.                                                        |

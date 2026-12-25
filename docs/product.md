# Product

Locked with the owner on 2026-12-25. Change it only with their agreement.

## Features

| Area        | What we build                                                                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bots        | Create, edit, duplicate, delete. Each has a name, avatar, role, memory, tools, model and voice.                                                                                                                                                                           |
| Models      | The owner's own Claude Code or Codex login first. API keys (OpenAI, Anthropic, Gemini, OpenRouter) and local or OpenAI-compatible servers are optional.                                                                                                                   |
| Chats       | Several threads per bot. Group chats with `@mentions`. Bot-to-bot replies stop after 6 hops.                                                                                                                                                                              |
| Memory      | Long-term per bot, plus a summary per thread. The owner can read, edit and delete it.                                                                                                                                                                                     |
| Skills      | Instruction files a bot follows for a kind of task.                                                                                                                                                                                                                       |
| Files       | Photos, PDFs, text and code files, Word (.docx) and Excel (.xlsx) can be added to a message.                                                                                                                                                                              |
| Library     | Documents (text, Word, Excel) the owner gives one bot. It searches and reads them when a task needs it.                                                                                                                                                                   |
| Artifacts   | Documents, tables, charts and simple HTML shown beside the chat. Local only.                                                                                                                                                                                              |
| Tools       | MCP over HTTPS, stdio MCP from an explicit allowlist, OpenAPI import, and one-click connections for Gmail, Google Calendar, Google Drive, Notion, Linear and others.                                                                                                      |
| Browser     | One separate browser profile per bot. The owner can watch, take over and approve.                                                                                                                                                                                         |
| Code runner | Python and JavaScript in a sandbox without access to the owner's files.                                                                                                                                                                                                   |
| Schedules   | "Every weekday at 8am, summarise my inbox." Shows every run.                                                                                                                                                                                                              |
| Telegram    | One Telegram bot per RightThere bot, or one shared bot with routing. Owner chooses. Only allowed user IDs.                                                                                                                                                                |
| Calls       | Live voice with interruption, from the desktop app or a call page opened in Telegram.                                                                                                                                                                                     |
| Meetings    | The bot joins Google Meet or Teams as a named guest, when assigned to a calendar event or schedule. For Zoom and every other app it listens along on the owner's computer. Up to three bots can join one meeting; notes are written once. Notes and a summary afterwards. |
| Programs    | Bots read and use the programs that are open on this computer. Every look, click and text asks first.                                                                                                                                                                     |
| Voices      | Owner chooses, per bot, for calls and meetings: Gemini Live, installed local speech models, ElevenLabs with their own key and voices, or the operating system's voices.                                                                                                   |
| Hosting     | Local by default. Optional own server with Docker Compose. The desktop app switches between them.                                                                                                                                                                         |

## Not building

Mobile apps, WhatsApp, billing or paid plans, public shareable dashboards, team accounts, required
paid gateways. Composio may come later as an optional connector with the owner's own key; the owner
has not confirmed it yet.

## Phases

| Phase         | Delivers                                                                                                           | Done when                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 0. Foundation | Repo, CI, these docs, and tests of the risky assumptions                                                           | Every risk below has a measured result                                               |
| 1. Core app   | Desktop and web UI, bots, chat, groups, memory, skills, light artifacts, secret vault, backup, Local/Remote switch | Several bots keep working after a restart, and no secret is readable through the API |
| 2. Tools      | MCP, OpenAPI, connectors, approvals, audit log, schedules, browser, code runner, diagnostics                       | No outside change happens without approval                                           |
| 3. Telegram   | Allowlist, routing, approvals from Telegram, summaries                                                             | Strangers are ignored and no message is lost or repeated                             |
| 4a. Calls     | Desktop and Telegram calls with interruption                                                                       | A call works from a phone on mobile data                                             |
| 4b. Meetings  | Join by calendar, consent notice, notes, summary, speaking                                                         | A real meeting gives a summary with owners and action items                          |
| 5. Release    | Docker Compose, HTTPS guide, installers, Mac testing                                                               | A clean server works from the docs alone                                             |
| 6. Optional   | One shared Linux computer for bots, using WSL containers or Apple virtualization                                   | Decided after release                                                                |

State on 2026-12-25: Phases 1 to 5 are built. Open before release, because they need the owner or a real
service: a real Telegram bot, a call from a phone, a real Google Meet, macOS, and hosting on a real
server. Joining a real Teams
meeting is also open. Phase 6 waits until the owner asks for it.

## Phase 0 risks

The owner closed Phase 0 on 2026-12-25 with three tests still open: the phone microphone, a real Google
Meet, and a Codex reply. The first two must pass before Phases 4a and 4b start.

| Risk          | Question to answer                                                                    | Result                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude CLI    | Does a reply stream through the real CLI on the owner's plan, and how fast?           | Yes, 2026-12-25. First text after 1.5 to 2.5 s with Haiku, about 670 input tokens for a short question. Account email and `@path` file leaks found and closed.                |
| Codex CLI     | Same, through `codex app-server`.                                                     | Codex 0.180.0 connects and reports its sign-in state. A reply is not tested: the owner has not signed in.                                                                     |
| Telegram mic  | Does the microphone work in a Telegram Mini App on iPhone and Android?                | Page works in desktop Chrome with a fake microphone. No phone tried.                                                                                                          |
| Local speech  | Are speech-to-text and text-to-speech faster than real time on a Ryzen 5 5600GT?      | Listening yes: Parakeet v3 took 0.05x real time with near-perfect text. Speaking no: Kokoro int8 took 1.04x to 1.42x at its best thread count. Windows' own voice took 0.04x. |
| Meeting audio | Can a bot join a real Google Meet, be heard without a virtual cable, and hear others? | Audio works both ways between two Chrome sessions on a stand-in page with a strict script policy. Real Meet not tried.                                                        |

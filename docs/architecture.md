# Architecture

The code is in `packages/llm`, `server`, `web` and `desktop`. Everything below exists except the shared
Linux computer of Phase 6.

```text
 Desktop (Electron)      Browser        Telegram chat
  UI, tray, audio           |                     |
        +------ HTTPS / WebSocket, auth ----------+
                            |
              RightThere backend (Node 24)
   Local: Electron utility process on 127.0.0.1 | Remote: Docker on the owner's server
   +--------------------------------------------------------------+
   | router > per-thread queue > run loop > policy gate > tools   |
   | memory | schedules | triggers | voice | meetings | telegram  |
   | SQLite | encrypted vault | audit log | diagnostics           |
   +--------------------------------------------------------------+
        |                    |                     |
   engines: claude,     MCP, OpenAPI,        browser profile,
   codex, API keys      connectors           code sandbox
```

The page gets the live picture of a bot's browser over a WebSocket (`browser-view.ts`), and the steps of
the tools from `live-work.ts`, which keeps them in memory only.

## Stack

Electron, React, Vite, Tailwind and Base UI. Hono, oRPC and Zod. SQLite through `better-sqlite3`,
Drizzle migrations. Telegram through its HTTP API. `playwright-core` with the Chrome or Edge already on
the PC. MCP SDK. sherpa-onnx for listening, Pyodide for code. pnpm, Biome and Vitest. The Windows
installer is Squirrel, made by `packages/desktop/pack/make.ts`.

## Rules that keep it simple

- **One backend.** The same code runs locally and in Docker. No second database.
- **One run at a time per thread**, several threads at once, with a global limit.
- **Runs are saved.** Approval pauses a run and stores the exact action. Resuming never repeats an
  action that finished or may have finished.
- **Engines only think.** RightThere owns history, memory, tools and approvals. CLI engines run with
  built-in tools, settings and session files turned off.
- **Voice is a layer** over normal runs, so memory, tools and approvals work the same when spoken. Talking
  with held keys is `voice/talk.ts` in the web app, the window in `desktop/src/talk.ts`, and `aloud.ts` in the
  server, which gives a reply sentence by sentence while it is written.
- **Meeting audio stays on the device that captured it** when local transcription is chosen; only
  text goes to a remote backend.
- **Clients re-read.** The server announces that something changed; clients fetch the new state.
- **Local and Remote are separate.** Each has its own login. Moving data is an explicit export. The
  desktop app opens one at a time, and the local server stops while a remote one is open. A remote
  server sits behind an HTTPS proxy on its own machine, named in `RIGHTTHERE_PUBLIC_URL`.

## Engine contract

`packages/llm/src/engine.ts` defines `status()`, `models()` and `run()`. `models()` says what each model
`accepts` besides text, and `chat.ts` passes `run()` only such photos and PDFs. They are kept in the table
`message_files`. `run()` streams text and ends with one
`done` event or a typed `EngineError`. `plan_refused` means the provider will not count the use
against the plan: tell the owner and stop. Never switch to paid billing by itself.

`packages/server/src/providers.ts` lists the engines: Claude Code and Codex through their own programs,
Anthropic through its SDK, and OpenAI, Gemini, OpenRouter and local servers through the chat
completions API they share.

## The screen, the mouse and the keyboard

`screen.ts` offers the tools and holds the grant of one window; `screen-rules.ts` has the rules without
side effects. `hands.ts` starts a helper (`hands-windows.*` or `hands-mac.js`) and checks every line it
says. `control.ts` decides who has the mouse: a bot settles, acts, is paused by a touch, and goes on or
stops. The toolbox asks `judge` of the screen before each step, also inside a batch, and runs the steps
of a chat one after another. Nothing here is saved but the names of the steps.

`guide.ts` in the server asks the desktop app over their pipe to draw a box, and waits for its answer;
`guide.ts` in the desktop app draws it in a window that lets the mouse through. The helpers say places as
their system counts them, pixels on Windows and points on macOS, and only the desktop app converts them.
Without the desktop app the `point` tools are not offered.

## Project folders

`projects.ts` keeps the folders the owner chose and which bots know each. `project-map.ts` makes a
map of at most 4000 characters from git's file list and log, the README and manifests. It is made
again when the commit changed, looked at once a minute at most, and goes into the system prompt as
outside text, and into meetings only for a bot that attends for the owner.

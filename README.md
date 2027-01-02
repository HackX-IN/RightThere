# RightThere

**I'm there, for anything.** A free, open-source personal AI teammate for macOS and Windows.

[![CI](https://github.com/HackX-IN/RightThere/actions/workflows/ci.yml/badge.svg)](https://github.com/HackX-IN/RightThere/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/HackX-IN/RightThere)](https://github.com/HackX-IN/RightThere/releases/latest)
[![Licence](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)

[Website](https://hackx-in.github.io/RightThere/) ·
[Download](https://github.com/HackX-IN/RightThere/releases/latest) ·
[Microsoft Store](https://apps.microsoft.com/detail/9NLXNXJZN283) ·
[Guide](https://hackx-in.github.io/RightThere/docs.html) ·
[Changelog](CHANGELOG.md)

![Making a first bot in RightThere, 30 seconds. Real app, made-up data.](docs/assets/first-bot-demo.gif)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/assets/app-dark.webp">
  <img src="website/assets/app-light.webp" alt="RightThere with six bots on the left, and an email that waits for the owner's approval">
</picture>

## What your bots do

- Chat, remember how you work, and work together in group chats.
- Use your apps through your own Composio account, MCP servers, web APIs and programs.
- Browse in a browser of their own, and run Python and JavaScript in a sandbox.
- Keep schedules, start on new email or a webhook, and know your project folders.
- Talk with you hands-free, from any program.
- Use the programs on your computer, Chrome and the system's settings included, and show each step.
- Attend Google Meet calls: they listen, answer when asked and write the notes.
- Answer on Telegram, with voice notes and a reply you can watch being written.
- **Ask you first** before they send, delete, buy or publish anything. The rest they just do.

They run on your Claude Code or Codex sign-in, an API key, or a local model. Everything stays on your
computer, or on your own server.

[How it compares with Hermes Agent and OpenClaw](https://hackx-in.github.io/RightThere/compare.html)

| Talk from any program                                                 | Meetings                                                                                |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![The talk panel with a bot's answer](website/assets/talk-light.webp) | ![A bot in a meeting, with the transcript beside it](website/assets/meeting-light.webp) |

## Which model works best

Eleven made-up tasks with tools, through the real chat and approvals: reading mail with filters, asking
before sending, taking a no, going on after a yes, ignoring orders hidden in a mail, and more.

| Model      | Runs with           | Tasks passed                   | Middle time per task |
| ---------- | ------------------- | ------------------------------ | -------------------- |
| Sonnet 5.6 | Claude Code sign-in | 33 of 33                       | 5 s                  |
| Haiku 5.5  | Claude Code sign-in | 33 of 33                       | 6 s                  |
| GPT-6-Luna | Codex sign-in       | 29 of 33                       | 9 s                  |
| qwen3.5:4b | Local, Ollama       | 6 of 11                        | 39 s                 |
| qwen3.5:2b | Local, Ollama       | 4 of 10, one ended in an error | 59 s                 |
| qwen3:1.7b | Local, Ollama       | 2 of 10, cannot see images     | 11 s                 |

Measured on 31 December 2026. The plans ran each task three times, the local models once, on a PC without
a graphics card (Ryzen 5 5600GT) and with 16,000 tokens of context. Local models of this size can chat, but
they are not ready for work with your apps, and the best of the three followed an order hidden in a mail. Sending still waits for your yes with every model. Larger local models and live meetings with a
local model are not measured yet. [All tasks and details](docs/engines.md)

## Download and install

On Windows, the simplest way is the
[Microsoft Store](https://apps.microsoft.com/detail/9NLXNXJZN283): it opens without a warning. A new
version can reach the Store a few days later than the release here.

Or get the installer for Windows (64-bit) or macOS (Apple Silicon) from the
[latest release](https://github.com/HackX-IN/RightThere/releases/latest). The
installers are not signed, so your system warns you:

- **Windows:** "More info", then "Run anyway".
- **macOS:** see below.

### macOS (Apple Silicon)

1. Download the `.dmg` from the [latest release](https://github.com/HackX-IN/RightThere/releases/latest).
2. Open it and drag RightThere onto Applications.
3. Open RightThere. macOS says it could not verify it: click **Done**, not "Move to Trash".

Then use one of these, once.

- **Option A, no Terminal:** open **System Settings > Privacy & Security**, scroll to Security, click
  **Open Anyway** next to RightThere, and enter your Mac password. The button stays for about an hour
  after you tried to open the app.
- **Option B, one line in Terminal** (also if macOS says the app is "damaged"):

  ```
  xattr -cr /Applications/RightThere.app
  ```

## Develop

Install Node 24 and pnpm.

```
pnpm install
pnpm check                                   # lint, types, tests
pnpm e2e                                     # main journeys in a real browser
pnpm --filter @rightthere/web build
pnpm desktop                                 # open the app from the source
pnpm package                                 # make an installer
node website/make.ts                         # build the website into website/dist
node packages/server/test/shots.ts           # take the website's pictures of the app again
```

## Documents

- [Product](docs/product.md) and [architecture](docs/architecture.md)
- [Security](docs/security.md), and [how to report a problem](SECURITY.md)
- [Host it yourself](docs/hosting.md)
- [Contributing](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for adapted work.

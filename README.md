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

![RightThere with its bots on the left and an email waiting for the owner's approval](website/assets/app.webp)

## What your bots do

- Chat, remember how you work, and work together in group chats.
- Use your apps through your own Composio account, MCP servers, web APIs and programs.
- Browse in a browser of their own, and run Python and JavaScript in a sandbox.
- Keep schedules, start on new email or a webhook, and know your project folders.
- Answer on Telegram with voice notes, and attend Google Meet calls.
- **Ask you first** before they send, delete, buy or publish anything.

They run on your Claude Code or Codex sign-in, an API key, or a local model. Everything stays on your
computer, or on your own server.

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
```

## Documents

- [Product](docs/product.md) and [architecture](docs/architecture.md)
- [Security](docs/security.md), and [how to report a problem](SECURITY.md)
- [Host it yourself](docs/hosting.md)
- [Contributing](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for adapted work.

# RightThere

**I'm there, for anything.**

A free, open-source personal AI teammate for macOS and Windows. It is in early development and has
no public release yet.

Bots that chat, remember and work on your computer: connectors, a browser of their own, schedules,
Telegram, voice, and Google Meet or ClickUp calls they can attend for you. Anything that sends, deletes or
changes something asks you first.

- [What we are building](docs/product.md)
- [Architecture](docs/architecture.md)
- [Security](docs/security.md), and [how to report a problem](SECURITY.md)
- [Host it yourself](docs/hosting.md)
- [Release checklist](docs/release.md)

To develop: install Node 24 and pnpm, then run `pnpm install` and `pnpm check`.
To open the desktop app from the source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
To make the Windows installer: `pnpm package`. It ends up in `packages/desktop/dist/installer`.

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for adapted work.

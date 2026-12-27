# RightThere

**I'm there, for anything.**

A free, open-source personal AI teammate for macOS and Windows. Version 0.9.0, a beta. No installer is
published yet.

Bots that chat, remember and work on your computer: connectors, a browser of their own, schedules,
triggers, project folders they know, Telegram with voice notes, and Google Meet or ClickUp calls they
can attend for you (one bot per meeting for now). Anything that sends, deletes or
changes something asks you first.

- [What we are building](docs/product.md)
- [Architecture](docs/architecture.md)
- [Security](docs/security.md), and [how to report a problem](SECURITY.md)
- [Host it yourself](docs/hosting.md)
- [Release checklist](docs/release.md) and [changes](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)

To develop: install Node 24 and pnpm, then run `pnpm install` and `pnpm check`.
To open the desktop app from the source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.
To make an installer: `pnpm package`. On Windows it ends up in `packages/desktop/dist/installer`; on a
Mac it makes a `.dmg` in `packages/desktop/dist`.

The website is in `website/`. `node website/make.ts` writes it to `website/dist`.

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE) for adapted work.

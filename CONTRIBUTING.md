# Contributing

Thank you for helping. RightThere is free and open source, under [Apache-2.0](LICENSE).

## Before you start

- **A bug:** open an issue with what you did, what happened and what you expected.
- **A feature:** open an issue first. [docs/product.md](docs/product.md) lists what is being built and
  what is left out, and [docs/decisions.md](docs/decisions.md) says why.
- **A security problem:** do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Set up

You need Node 24 and pnpm.

```
pnpm install
pnpm check      # lint, types and tests
pnpm e2e        # the main journeys, in your Google Chrome, with scripted replies
```

To open the desktop app from the source: `pnpm --filter @rightthere/web build`, then `pnpm desktop`.

## A good pull request

- One change, small enough to read in one sitting.
- `pnpm check` passes. A change to a main journey also passes `pnpm e2e`.
- Behaviour has a test. Tests never use real accounts, real keys or the network.
- It works on Windows and macOS. Say which one you tried.
- The rules in [AGENTS.md](AGENTS.md) under "Never break these" hold: secrets, approvals and
  untrusted text above all.
- No names, logos or product text of other products. Code you adapt keeps its licence notice, in the
  file and in [NOTICE](NOTICE).

By sending a change, you agree that it is licensed under Apache-2.0, as section 5 of the
[licence](LICENSE) says.

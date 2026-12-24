---
paths:
  - "packages/**/*.ts"
  - "apps/**/*.ts"
  - "apps/**/*.tsx"
---

# Security rules for product code

- Outbound requests to addresses that a user, bot or tool supplied go through the one guarded fetch:
  block private and metadata addresses after DNS resolution, pin the address, re-check redirects,
  cap size and time. Local model servers need an explicit owner exception.
- Start programs with an argument array and an allowlisted environment, never through a shell.
- Compare tokens and signatures in constant time.
- Redact before a log line is written, not when it is shown. Never log prompts, messages or tool
  arguments by default.
- Server listens on 127.0.0.1 and needs auth there too. Check `Origin` on WebSockets.
- Electron: `contextIsolation` and `sandbox` on, `nodeIntegration` off, a narrow preload, blocked
  navigation, and validated senders for IPC.
- Bot-made HTML renders in a sandboxed frame with its own origin and no network access.
- When a check cannot run, refuse.

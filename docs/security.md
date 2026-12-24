# Security

## What we protect

The owner's accounts, messages, memory, recordings, money and plan allowance, and other people in
their chats and meetings.

## Who we trust

- **Trusted:** the owner, signed in to the app or matched by Telegram user ID.
- **Limited:** engines and connected services. They see what a task needs, and nothing else.
- **Untrusted:** everyone else, and all content from outside, including MCP tool descriptions.

A model can always be tricked. Safety comes from the gate around it, not from its instructions.

## Threats and controls

| Threat                                     | Control                                                                                                                                                                                                                                                                                                                                                       | Phase |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Stored secrets are stolen                  | AES-256-GCM per record with the record ID bound in. Master key in the OS keychain, or a mounted secret file in Docker.                                                                                                                                                                                                                                        | 1     |
| A secret leaks in logs, errors or the API  | Redact before writing. APIs return only "set" or "not set".                                                                                                                                                                                                                                                                                                   | 1     |
| Hidden instructions make a bot act         | Outside text is marked as data. The policy gate decides by action, never by what the text says.                                                                                                                                                                                                                                                               | 1-2   |
| A tool claims to be read-only              | Ignore its claim. Known reads are listed by us. Unknown tools ask.                                                                                                                                                                                                                                                                                            | 2     |
| An approval is reused or changed           | Bound to one exact action, single use, expires after 30 minutes, checked again at execution                                                                                                                                                                                                                                                                   | 2     |
| An action runs twice after a crash         | Save intent before acting. If the result is unknown, ask the owner.                                                                                                                                                                                                                                                                                           | 2     |
| An imported tool reaches private addresses | One guarded fetch: checks after DNS, pinned address, redirects re-checked                                                                                                                                                                                                                                                                                     | 2     |
| A stdio MCP server runs anything           | Off by default. Exact command allowlist, clean environment, clear warning.                                                                                                                                                                                                                                                                                    | 2     |
| A bot's browser uses the owner's logins    | Separate profile per bot. Owner signs in. Bot never types passwords or card numbers.                                                                                                                                                                                                                                                                          | 2     |
| Bot-made HTML steals data                  | `/viewer` page in a `sandbox="allow-scripts"` frame: its own origin, no network by content policy, gets the page once by message and holds no key                                                                                                                                                                                                             | 1     |
| A link or picture in a reply leaks text    | Pictures are never loaded; a link shows its whole address and opens only after the owner confirms                                                                                                                                                                                                                                                             |
| Someone on this PC opens the web app       | Every API call needs the access key. The browser keeps it in local storage, not a cookie, because cookies are shared between local ports. The page allows only its own scripts                                                                                                                                                                                |
| Another website talks to the local server  | Auth on localhost, `Origin` and `Host` checks                                                                                                                                                                                                                                                                                                                 | 1     |
| A stranger messages the Telegram bot       | Numeric ID allowlist checked before anything else. Strangers get no reply and use no allowance.                                                                                                                                                                                                                                                               | 3     |
| A call link is guessed or shared           | Verify Telegram's signed data and its age, check the allowlist, short-lived single-use token                                                                                                                                                                                                                                                                  | 4a    |
| The plan's account email reaches others    | Claude Code shows the model the account's email and no documented setting stops it. The engine removes the address and its common spellings from every reply and error, tells the bot not to mention it, and does not reply if it cannot read which address to remove. Only `revealAccountEmail` turns this off. A bot could still hint at it in other words. | 0     |
| A message makes the CLI read a file        | Claude Code opens any `@path` in a prompt, even with every tool off. `CLAUDE_CODE_DISABLE_ATTACHMENTS` stops it. `spikes/claude-cli.ts` checks this against the real CLI; run it after each Claude Code update.                                                                                                                                               | 0     |
| Bots loop or burn allowance                | 6-hop limit, repeat detection, per-bot limits, one stop-everything button                                                                                                                                                                                                                                                                                     | 1-2   |
| People are recorded without knowing        | The bot's name says what it is, it posts a notice on joining, and the app shows a live indicator and a reminder                                                                                                                                                                                                                                               | 4b    |
| A voice is copied without consent          | Only voices the owner has the right to use. Say so where they add one.                                                                                                                                                                                                                                                                                        | 4     |
| A backup exposes everything                | Encrypted with a passphrase. Secrets left out unless chosen.                                                                                                                                                                                                                                                                                                  | 1     |
| A dependency is malicious                  | Lockfile, no install scripts by default, audit in CI, licence check before release                                                                                                                                                                                                                                                                            | 0     |

## Always ask the owner

Sending or replying to anyone, posting, deleting, buying, changing calendars or shared data, granting
access, installing anything, and signing in. "Always allow" is offered only for one tool on one
connection, and never for buying, deleting or granting access.

## Audit log

Every tool call is recorded: time, bot, tool, decision, who approved and result. Arguments and
content are not stored in it.

## Reporting a problem

Before the first public release, add `SECURITY.md` with a private reporting address.

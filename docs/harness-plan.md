# Making replies fast, sticky and calm

Research and code audit of 29 December 2026. A proposal, not a decision. Nothing here is built unless
it says so. "Read" means checked in the code; "likely" means inferred.

## What the owner saw

A chat that totalled bank debits from about 200 mails: slow replies, "yes" or "go" that did nothing,
an approval at every step, and a Telegram card full of code.

## Done, in 1.0.2

- A step's kept result holds its start and its end, so next-page marks survive.
- Proposals 1 to 4: an approved action has 10 minutes (15 with progress); the bot is told why a call
  failed, and that only something that looks may be tried again; Composio is asked to return results
  directly; actions from earlier replies come back cut down. Tested with stand-ins, not with Composio.
- The tool instructions ask for narrow queries built from the owner's words.
- The approval message says in plain words what will happen. The arguments are folded below it.

Also done: the Telegram card is sent at once and explained by editing it; replies are formatted
before they are split and fall back to plain text; an expired card offers "Ask again"; Settings shows
a connector that signed you out; thin tool descriptions and the hand-over line are fuller; the eval set
is `packages/server/test/behaviour-live.ts`.

Still open: working notes per chat, refreshing tool lists on start and on change, the same plain words
on the card in the app, and the two that need the owner (6 and 12).

## Since the first list (29 December, in 1.0.2)

Done: working notes per chat; tool lists refreshed at start and when a server says they changed;
signed-out connectors shown; "Ask again"; plain words on both approval cards; code allowed for one
task (decision 68); a declined action is not asked for again; one card per waiting action; connected
accounts answered at once from memory; a progress line that names the step a bot is really on.

| #   | Still open                                           | Why not done                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6   | Resume the CLI session instead of replaying the chat | Measured on Haiku with a chat of 800 lines: 2.3 s resumed, 2.5 s replayed. Resuming writes far fewer cache tokens (about 60 against 23,000), so it saves plan allowance, not time. It also keeps the chat in files on disk, against decision 9. The owner's call |
| 11  | An eval set from real failures                       | `packages/server/test/behaviour-live.ts` has the first cases                                                                                                                                                                                                     |
| 12  | Read-only Composio tools whose names do not say so   | Judged from the name alone, on purpose                                                                                                                                                                                                                           |

## Approvals and progress elsewhere

- OpenClaw keeps an "allow always" list of commands with an expiry, and never saves inline code
  there ([exec approvals](https://docs.openclaw.ai/tools/exec-approvals)). Here code gets no
  "Always allow" either, only one task.
- Anthropic reports that people accept nearly every prompt and stop reading them
  ([auto mode](https://anthropic.com/engineering/claude-code-auto-mode)), so fewer cards matters for
  safety too.
- MCP annotations are hints a server can get wrong
  ([note](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)), so the card
  always shows the real arguments, and the plain words only add to them.
- A status that names the real step is trusted more than a spinner. Nothing shown is invented.

## Bots in a group, and tools

- Several agents cost far more tokens and suit work that splits apart, not work that shares one
  context. Keep one bot for one job; hand over only for another bot's tools or role.
- Already in place: a hand-over needs an @ and says what is needed; at most 6 hops and 12 hand-overs;
  many tools are found with `find_tools` instead of all being listed.
- Worth doing: name what is wanted back in a hand-over, and lengthen thin tool descriptions, which
  Anthropic calls the largest factor in correct tool use.

Sources: [building effective agents](https://www.anthropic.com/engineering/building-effective-agents),
[multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system),
[define tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools).

## Prompting, from Anthropic's guides

- Say what to do, and why. Group instructions under tags. Avoid shouting.
- Haiku 5.5 at low effort skips calls more often, mostly with long prompts. `medium` halves early
  stopping and more than doubles output tokens.
- Measure every change. Here a rewrite that followed the guide dropped "yes" from 12 of 12 calls to
  5 of 12. Keeping the old follow-up sentence at the end brought it back.

Sources: [prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices),
[Haiku 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5),
[context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents),
[writing tools](https://www.anthropic.com/engineering/writing-tools-for-agents),
[evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents),
[tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool),
[MCP specification](https://modelcontextprotocol.io/specification/2026-07-28),
[Composio approvals](https://docs.composio.dev/docs/governance/approvals).

## Not checked

Live timings, the output limit of the CLI for tool results, and whether Composio's own approval
prompts reach a headless CLI.

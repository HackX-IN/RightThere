@AGENTS.md

## Claude Code

Project skills: `handoff` (end of a session), `ui-work` (any screen or motion), `reference-study`
(learning from Rakazo, OpenClaw or OpenMausBot), `security-check` (secrets, tools, network, auth).

Installed skills to use when their moment comes:

| Moment                           | Skill                                                               |
| -------------------------------- | ------------------------------------------------------------------- |
| New component or large trade-off | `engineering:system-design`, `engineering:architecture`             |
| Claude API or Agent SDK code     | `claude-api`                                                        |
| Planning tests for a feature     | `engineering:testing-strategy`                                      |
| Unclear bug                      | `engineering:debug`                                                 |
| Seeing a change work in the app  | `run`                                                               |
| Finished code change             | `code-review`, plus `security-review` when `security-check` applied |
| Release                          | `engineering:deploy-checklist`                                      |

They live on the owner's machine. If one is missing, say so and carry on with these docs.

Use parallel subagents for independent research, separate modules and reviews. Two agents never edit
the same files. Check their results before relying on them.

Hooks in `.claude/settings.json` load the handoff at the start, format edited files, block secrets
and ask for a handoff update when it is stale. If a hook blocks you, fix the cause. Do not go around it.

## Platforms

RightThere runs on macOS and Windows, and in a browser on any system. A fix for one must not break
another.

- Before changing code, look for what differs by system: `process.platform` in the desktop app and
  server, `desktop.platform` and `lib/keys.ts` in the web app, `packages/desktop/pack/make.ts`.
- Keep a system's behaviour inside its own branch. Read what the other branches do before editing.
- Shortcuts follow the owner's keyboard: ⌘, ⇧ and ⌥ on a Mac, Ctrl, Shift and Alt elsewhere. Use
  `hasMod` to read them, `MOD` and `SHIFT` to show them, and `ControlOrMeta` in browser tests.
- Test both sides of every branch you touched. Say which system was only simulated, and never report
  it as tested on the real one.

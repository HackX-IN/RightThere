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

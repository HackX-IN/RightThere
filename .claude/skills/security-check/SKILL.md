---
name: security-check
description: Check a RightThere change that touches secrets, logins, tools, approvals, MCP, OpenAPI, network requests, Telegram, voice links, browser control, meetings, bot-made HTML, Electron or backups. Use while designing it and again before calling it done.
---

# Security check

1. Find the rows in `docs/security.md` that the change touches. Add a row for any new threat.
2. Answer in one line each:
   - Who can reach this, and what proves who they are?
   - Which text here came from outside, and can it reach an action?
   - What happens when the check fails, times out or runs twice?
   - Where could a secret or private message leak: logs, errors, URLs, process lists, prompts, exports?
   - Can the owner see it, stop it and undo it?
3. Write a test for the refusal, not only the success: wrong user, expired or reused approval,
   changed arguments, private address, bad signature.
4. Run `pnpm check`, then `security-review` on the diff.
5. Report what is enforced in code, what relies on the model behaving, and what is untested.

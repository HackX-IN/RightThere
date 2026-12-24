---
name: handoff
description: Update docs/HANDOFF.md so another session can continue RightThere without this chat. Use before ending a session that changed anything, before compacting, when the stop hook asks, or when the user says handoff, wrap up, save progress or switch session.
---

# Handoff

1. Look at the truth, not memory: `git status --short`, `git log --oneline -5`, and the last
   `pnpm check` result. Run the check again if code changed since.
2. Rewrite `docs/HANDOFF.md` in place, keeping its headings. It is a snapshot, not a diary: remove
   what is finished or no longer true. Keep it under 70 lines.
3. For each item say what is proven and how: real service, fake, or not run.
4. Make "Next" a list someone can start without asking. Name files and what done looks like.
5. Put lasting choices in `docs/decisions.md` and scope changes in `docs/product.md`, not here.
6. Never include secrets, tokens, email addresses or private message content.

Check: could a new session, given only the repo, name the next step and its risks? If not, fix it.

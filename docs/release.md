# Release checklist

Nothing has been released yet. Go through this in order. Stop at the first step that fails.

## Before

- [ ] `pnpm check` passes on Windows and on macOS. CI has not run yet, because there is no remote.
- [ ] The real tests in `docs/HANDOFF.md` under "Waiting on the owner" are done.
- [ ] `pnpm audit --prod` finds nothing, and no new licence needs a line in `NOTICE`.
- [ ] The version in `packages/desktop/package.json` is new.
- [ ] Turn on private vulnerability reporting in the repository, which `SECURITY.md` points to.

## Windows

- [ ] `pnpm package` on Windows makes `packages/desktop/dist/installer/RightThere-<version>-setup.exe`.
- [ ] Install it on a PC without Node. Create a bot, get a reply, make a call, restart the PC, uninstall.
- [ ] It is unsigned, so Windows warns the person who opens it. Say so in the release notes.

## macOS

- [ ] `pnpm package` on a Mac. This has never been run, and the app still needs an `.icns` icon.
- [ ] Open it, allow the microphone, and make a call.
- [ ] Without Apple signing, people must allow the app by hand in System Settings. Say so.

## Hosting

- [ ] Follow `docs/hosting.md` on an empty server, using only what it says.

## Publish

- [ ] Checksums of every file are in the release notes.
- [ ] The owner says yes. Publishing is their decision each time.

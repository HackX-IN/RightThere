# Release checklist

Nothing has been released yet. Go through this in order. Stop at the first step that fails.

## Before

- [ ] CI is green on Windows, macOS and Ubuntu for the commit to release.
- [ ] The real tests in `docs/HANDOFF.md` under "Waiting on the owner" are done.
- [ ] `pnpm audit --prod` finds nothing, and no new licence needs a line in `NOTICE`.
- [ ] The version is new and the same in every `package.json`, and `CHANGELOG.md` says what changed.
- [ ] Commits carry the address the owner wants to be public.
- [ ] Turn on private vulnerability reporting in the repository, which `SECURITY.md` points to.

## Windows

- [ ] `pnpm package` on Windows makes `packages/desktop/dist/installer/RightThere-<version>-setup.exe`.
- [ ] Install it on a PC without Node. Create a bot, get a reply, play a voice sample, restart the PC, uninstall.
- [ ] It is unsigned, so Windows warns the person who opens it. Say so in the release notes.

- [ ] Set `ICON_URL` to the public https address of `packages/desktop/icons/icon.ico` when building.
      Without it the installer points at a file on the build machine.

## macOS

- [ ] `pnpm package` on a Mac, then install from the `.dmg` it makes.
- [ ] Open it, allow the microphone, and send a voice message.
- [ ] Without Apple signing, people must allow the app by hand in System Settings. Say so.

## Hosting

- [ ] Follow `docs/hosting.md` on an empty server, using only what it says.

## Website

- [ ] `node website/make.ts`, then open `website/dist/index.html`. Six pages, no server needed.
- [ ] Its download buttons point at the latest GitHub release, so publish the release first.
- [ ] Put `website/dist` on the chosen host. GitHub Pages needs the repository public on a free plan.
- [ ] Take "No installer is published yet" out of `CHANGELOG.md` and `README.md`, and rebuild.

## Publish

The **Installers** workflow builds the Windows and macOS files with checksums, by hand from the
Actions tab or when a tag is pushed. It publishes nothing.

- [ ] Tag the commit `vX.Y.Z`, the same three numbers as the version in
      `packages/desktop/package.json`. Any other form of tag is ignored by the update check.
- [ ] Make a GitHub release of that tag in `HackX-IN/RightThere` and attach the installers. It must
      not be a draft or a pre-release: the app asks only for the latest full release.
- [ ] The repository must be public. While it is private the check gets 404 and shows nothing.
      If the repository moves, change `REPOSITORY` in `packages/desktop/src/updates.ts`.
- [ ] Start from `docs/release-notes-0.9.0.md`. Checksums of every file are in the release notes.
- [ ] The owner says yes. Publishing is their decision each time.

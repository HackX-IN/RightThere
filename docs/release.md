# Release checklist

Go through this in order for each version. Stop at the first step that fails.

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

## Microsoft Store

- [x] Once: the owner opens a free individual account at <https://storedeveloper.microsoft.com> (ID and
      selfie), then reserves the app name in Partner Center.
- [x] Once (Store ID 9NLXNXJZN283): copy the three values under **Product identity** into the repository variables `MSIX_NAME`
      (Package/Identity/Name), `MSIX_PUBLISHER` (Package/Identity/Publisher) and `MSIX_PUBLISHER_NAME`
      (Package/Properties/PublisherDisplayName).
- [x] Run the **Store package** workflow, download its `.msix` and upload it in Partner Center. It asks
      why the app needs `runFullTrust`: it is a desktop app that runs a local server, a browser and the
      owner's own programs. Privacy policy: the website's `privacy.html`.
- [x] Answer the age rating questions.
- [ ] The owner reviews the draft and presses **Submit for certification**.
- [ ] When it is listed, point the website's Windows button to the Store.

## macOS

- [ ] `scripts/build-dmg.sh` on a Mac signs the app ad-hoc, makes the `.dmg` and its `.sha256`, and
      checks both the signature and what is in the image. Then install from that `.dmg`.
- [ ] Open it, allow the microphone, and send a voice message.
- [ ] Without Apple signing, people must allow the app by hand. The steps are in
      `docs/install-macos.md` (added to every release), the image's "READ ME", `README.md` and the
      website's download page: change them together.

## Hosting

- [ ] Follow `docs/hosting.md` on an empty server, using only what it says.

## Publish

- [ ] Write `docs/release-notes-<version>.md` and the entry in `CHANGELOG.md`.
- [ ] The owner says yes. Publishing is their decision each time.
- [ ] Tag the commit `vX.Y.Z`, the same three numbers as the version in
      `packages/desktop/package.json`, and push the tag. The **Installers** workflow builds the Windows
      and macOS files and publishes the release with them, the notes and their checksums. Started by
      hand from the Actions tab it only builds.
- [ ] The website's download buttons point at this version's files: a new version number goes to
      `main` together with its tag, or they lead nowhere until the release exists.
- [ ] It must stay a full release, not a draft or a pre-release: the app asks only for the latest one.
- [ ] If the repository moves, change `REPOSITORY` in `packages/desktop/src/updates.ts` and `REPO` in
      `website/make.ts`.

## Website

The **Website** workflow builds `website/` and puts it on GitHub Pages when `main` changes what the
pages show. To see it first: `node website/make.ts`, then open `website/dist/index.html`.

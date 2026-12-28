## Install on macOS (Apple Silicon)

1. Open the `.dmg` and drag RightThere onto Applications.
2. Open RightThere. macOS says it could not verify it: click **Done**, not "Move to Trash".

Then use one of these, once.

**Option A, no Terminal:** open **System Settings > Privacy & Security**, scroll to Security, click
**Open Anyway** next to RightThere, and enter your Mac password. The button stays for about an hour
after you tried to open the app.

**Option B, one line in Terminal** (also if macOS says the app is "damaged"):

```
xattr -cr /Applications/RightThere.app
```

The app is free and is not signed with an Apple certificate, which is why macOS asks. Only do this
for a file from the release page of this project.

# Host RightThere yourself

You do not need this. The desktop app runs everything on your own computer. Host it when your bots
should work while that computer is off, or when you want calls from Telegram, which need an https
address.

You need a Linux server with Docker, a domain name that points to it, and ports 80 and 443 open.

> The files here have not been run on a real server yet. Tell us what you find.

## Start it

```
git clone <this repository> rightthere
cd rightthere/hosting
(umask 077 && openssl rand -base64 32 > vault-key)
sudo chown 1000 vault-key
echo "DOMAIN=bots.example.com" > .env
docker compose up --detach --build
```

`vault-key` encrypts every key and login RightThere stores. Keep a copy somewhere safe: without it
nobody can read them again. It never goes into the image, and Git ignores it.

Then read the access key and enter it at `https://bots.example.com`, or in the desktop app under
Settings, General, Use my server:

```
docker compose exec rightthere cat /data/access-token
```

Whoever has the access key is you. Do not share it.

## Models

- **Your own key, or a model server:** connect it in Settings, Models.
- **Your Claude plan:** put `INSTALL_CLAUDE=true` in `.env`, build again and sign in once with
  `docker compose exec -it rightthere claude`. The login stays with Claude Code in its own volume.
  A plan is for the person who signed in, so do this only on a server that you alone use.

## What is different on a server

- The image holds no browser. Browser control, the code runner and joining meetings say so when a
  bot tries them. They work in the desktop app, or without Docker on a machine with Chrome.
- The first call needs the speech model: Settings, Voice. It takes about 700 MB in the data
  volume.
- Bots have voices from ElevenLabs or Gemini when you add a key. Without one, your browser speaks.

## Without Docker

Install Node 24 and pnpm, then:

```
pnpm install --frozen-lockfile
pnpm --filter @rightthere/web build
RIGHTTHERE_PUBLIC_URL=https://bots.example.com node packages/server/src/main.ts
caddy reverse-proxy --from bots.example.com --to 127.0.0.1:8786
```

RightThere listens on 127.0.0.1 only. Keep it that way, and let Caddy or another HTTPS proxy on the
same machine face the network. The proxy must pass the `Host` header on, as Caddy does. A server
without a system keychain needs `RIGHTTHERE_VAULT_KEY_FILE`, made as above.

## Settings

| Variable                    | Meaning                                                  | Default         |
| --------------------------- | -------------------------------------------------------- | --------------- |
| `RIGHTTHERE_PUBLIC_URL`     | The https address people open                            | none            |
| `RIGHTTHERE_DATA_DIR`       | Chats, memory, models and the access key                 | `~/.rightthere` |
| `RIGHTTHERE_PORT`           | The port on 127.0.0.1                                    | `8786`          |
| `RIGHTTHERE_VAULT_KEY_FILE` | A file with the vault key instead of the system keychain | none            |
| `RIGHTTHERE_BROWSER`        | A Chrome or Chromium program to use                      | the installed   |

## Update and back up

Save a backup in Settings, Backup first. Then `git pull` and `docker compose up --detach --build`.
The backup file holds everything, encrypted with a passphrase you choose, and restores on any
computer.

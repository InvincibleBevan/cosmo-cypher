# COSMO-CYPHER

**Creator and maintainer: Bevansoceity. All project credit for COSMO-CYPHER goes to Bevansoceity.**

COSMO-CYPHER is an independently implemented Baileys WhatsApp bot with a public pairing portal. The portal supports a one-time QR or phone-number code and sends the generated `SESSION_ID` only to the same linked WhatsApp account's own chat. The session credential is never displayed by the website or returned to its browser API.

> **Account security:** A `SESSION_ID` grants access to the linked WhatsApp session. Keep it secret, do not post it in a repository or screenshot, and unlink the device from WhatsApp if you suspect it was exposed. Use only accounts you own or are authorized to administer.

## Features

The bot includes a help menu, owner controls, group moderation commands, optional AI chat, allowlisted direct-media downloads, text-only anti-delete notices, opt-in status save/send/read/reply/reactions, optional message autoreactions, call rejection, virtual stars, and lightweight fun commands. Group tools, status handling, message capture, AI, downloads, autoreactions, and call rejection are off by default. Virtual stars have no cash value.

Commands use `!` by default: `!menu`, `!ping`, `!about`, `!ai <question>`, `!chat <message>`, `!download <HTTPS URL>`, `!balance`, `!daily`, `!work`, `!joke`, `!coin`, `!8ball <question>`, `!kick`, `!promote`, `!demote`, `!delete`, and owner-only `!status-send <saved-id>`. Group moderation requires `GROUP_TOOLS=true` and the sender to be a group admin or the configured owner. `!settings` displays the active feature flags to the owner.

Status saving stores supported media on the bot host only when `STATUS_SAVE=true`; saved items are capped at 100 and pruned after seven days. Anti-delete retains text only in memory, for up to two hours and at most 500 messages. The AI command sends the explicit prompt to the configured HTTPS AI provider. The download command accepts direct HTTPS file URLs only from the exact `MEDIA_ALLOWED_HOSTS` allowlist, blocks private-network destinations, and limits downloads to 18 MB.

## Pair your own WhatsApp

1. Open the public COSMO-CYPHER pairing website and choose **Phone code** or **QR code**.
2. Confirm that you own or are authorized to link the account. Complete the linking step in WhatsApp → **Settings** → **Linked devices**.
3. After the device connects, check that same WhatsApp account's own chat for the private `SESSION_ID` message. The page will not show the credential.
4. Place the value in the bot host's secret environment configuration as `SESSION_ID`. Keep the bot's auth file and data directory on persistent storage.

The portal holds pairing state only in process memory, streams each attempt over one short-lived HTTP connection, and expires attempts after five minutes. It applies per-process rate limits with hard-bounded IP and phone-cooldown trackers; new requests fail closed if a tracker reaches its cap and no expired entry can be reclaimed. These controls are not a shared, cross-instance abuse-prevention service, so production operators should also apply appropriate edge or reverse-proxy rate limits. The portal does not store WhatsApp auth state in the website database or filesystem. Browser telemetry collection is disabled for the project. Public hosting must support HTTPS and allow a streamed request to remain open for the five-minute pairing window.

## Requirements and local setup

Use Node.js 22 and the pinned pnpm version in `package.json`.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
```

Edit `.env` on the bot host. Set `OWNER_NUMBER` to the owner's international phone number using digits only, without a leading `+`. Pair the WhatsApp account through the portal, then set `SESSION_ID` in the private environment file or secret manager. Never commit `.env` or any auth/session file.

To run the pairing website and bot locally:

```sh
pnpm dev
# In a separate terminal, after setting SESSION_ID:
pnpm dev:bot
```

To build and run the website server:

```sh
pnpm check
pnpm test
pnpm build
pnpm start
```

The portal listens on `PORT` (3000 by default), serves `/api/health`, and provides the React site from the same Express server. `pnpm build` also compiles the standalone bot bundle into `dist/bot/`; run it with `pnpm start:bot` when a registered session and persistent storage are configured.

## Self-host the bot persistently

The website process and the WhatsApp bot process are separate services. The managed website container is not bot hosting: its filesystem and process lifetime are not durable. Run the bot on a persistent VPS or a container host with a mounted writable volume. For a single Docker container:

```sh
docker build -f bot/Dockerfile -t cosmo-cypher-bot .
docker run -d --name cosmo-cypher --restart unless-stopped \
  --env-file .env \
  -v cosmo-cypher-data:/data \
  cosmo-cypher-bot
```

The bot image stores the Baileys auth snapshot at `/data/cosmo.session`, RPG data under `/data`, and opt-in saved statuses under `/data/statuses`. The auth file takes precedence over `SESSION_ID` after the first start. Keep exactly one active bot process for a WhatsApp session; do not horizontally scale the bot or run two containers against the same auth file. Back up the volume securely, and use encrypted backups where available. The session file is a credential, not an ordinary application database.

For direct Node operation, run `pnpm build:bot` and then `pnpm start:bot`. Configure `AUTH_STORE_FILE`, `DATA_DIR`, and `STATUS_DIR` to durable paths. The bot writes auth snapshots atomically with restrictive file permissions and reconnects after transient disconnections. If WhatsApp logs out the device, the auth snapshot is removed; generate a fresh session ID through the portal.

## Configuration

Copy `.env.example` and set only the features you need. Defaults are conservative: `MODE=private` lets only the configured owner issue commands; `GROUP_TOOLS`, `ANTI_DELETE`, all status automation, `AUTO_REACT`, `REJECT_CALLS`, `AI_ENABLED`, and `DOWNLOAD_ENABLED` are off. `RPG_ENABLED` is on, but only stores virtual stars.

Use `MODE=public` only if you intend ordinary commands to be available to other users. Owner-only controls remain owner-gated. Enable status replies or reactions only after considering the privacy expectations of people whose statuses may be read or replied to. For AI, set `AI_ENABLED=true` and `AI_API_KEY`; the base URL must use HTTPS. For downloads, set both `DOWNLOAD_ENABLED=true` and an exact comma-separated list of trusted hostnames in `MEDIA_ALLOWED_HOSTS`.

See [the self-hosting and security guide](docs/self-hosting.md) for the environment-variable reference, container operations, data retention, and account-safety notes.

## Credits and third-party notices

**COSMO-CYPHER was created and is maintained by Bevansoceity; all project credit goes to Bevansoceity.** The bot uses [Baileys by WhiskeySockets](https://github.com/WhiskeySockets/Baileys). Its feature categories were inspired by [MALVIN-XD by MalvinTechInfo](https://github.com/MalvinTechInfo/MALVIN-XD); COSMO-CYPHER was independently implemented and does not copy MALVIN-XD source code. WhatsApp and its marks belong to their respective owners. COSMO-CYPHER is not affiliated with WhatsApp.

Baileys is an unofficial WhatsApp Web integration, and account restrictions may occur. The dependency is pinned to `@whiskeysockets/baileys` `7.0.0-rc14`, an upstream release-candidate build; review upstream changes and test upgrades before deploying them.

## License

COSMO-CYPHER project code is provided under the MIT License; see [LICENSE](LICENSE). Third-party dependencies retain their own licenses.

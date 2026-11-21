# Self-hosting and security

COSMO-CYPHER has two independent workloads: the public pairing portal and the persistent WhatsApp bot. Keep them separate. The portal handles temporary pairing QR/code material; the bot owns the registered session and runtime storage.

## Pairing portal

Run the web service with Node.js 22 and pnpm 10.18.0:

```sh
pnpm install --frozen-lockfile
pnpm build
PORT=3000 pnpm start
```

The service exposes `GET /api/health` and a single `POST /api/pairings` stream. The browser sends the selected mode, the user's explicit consent, and a phone number only for phone-code pairing. The same HTTP response streams temporary pairing state; there are no browser polling tokens or session-status lookup endpoints. This avoids losing in-memory pairing state when separate requests are routed to different application instances. If the browser closes the stream, the temporary socket is stopped and auth material is cleared.

Pairing attempts expire after five minutes. The service limits starts to three per source IP per ten minutes, limits phone-code requests for one number to one per thirty minutes, and caps the active attempts per process at four. These rate limits are in-memory and per process, not a cross-region abuse-prevention service. The website uses no database for sessions. The web container's filesystem must not be used to store bot credentials.

Use HTTPS in public deployments. The reverse proxy must preserve long-lived streaming responses and allow one connection to remain open for the pairing window. Do not enable request-body logging, session replay, or network telemetry on pairing routes. Do not expose QR values or phone codes in server logs, analytics events, URLs, or support tickets.

## Bot service

1. Create a private environment file from `.env.example` and set `OWNER_NUMBER` to the authorized operator's international number in digits only.
2. Generate a session ID through the public portal and retrieve it from the linked account's own WhatsApp chat. Store it as `SESSION_ID` in the private environment or secret manager.
3. Start one bot process with `pnpm dev:bot` for local development, or build with `pnpm build:bot` and run `pnpm start:bot` in production.
4. Mount persistent storage. Set `AUTH_STORE_FILE` to the durable auth snapshot; set `DATA_DIR` and `STATUS_DIR` to durable locations for economy data and optional status media.
5. Keep one active bot process for the WhatsApp session. Do not run multiple replicas or share one auth file concurrently. Use process supervision or a container restart policy for crash recovery.

The provided container is built from the repository root:

```sh
docker build -f bot/Dockerfile -t cosmo-cypher-bot .
docker run -d --name cosmo-cypher --restart unless-stopped \
  --env-file .env -v cosmo-cypher-data:/data cosmo-cypher-bot
```

The image sets `AUTH_STORE_FILE=/data/cosmo.session`, `DATA_DIR=/data`, and `STATUS_DIR=/data/statuses`. The file auth snapshot wins over the initial `SESSION_ID` environment value on restart. Protect the mounted volume and backups as account credentials. The snapshot is serialized and compressed for portability, **not encrypted**; use host-level disk encryption and encrypted backups.

When WhatsApp logs out the linked device, the bot removes its auth snapshot and exits with a failure status. Generate a new session through the portal, update `SESSION_ID`, and restart. If the session ID or auth file may have leaked, unlink the device from WhatsApp → Settings → Linked devices before generating a replacement.

## Feature controls and data handling

| Variable | Default | Effect |
| --- | --- | --- |
| `PREFIX` | `!` | Command prefix; at most four characters. |
| `MODE` | `private` | `private` restricts commands to `OWNER_NUMBER`; `public` permits ordinary commands from other senders. |
| `OWNER_NUMBER` | empty | International digits only; enables owner-only commands and owner notifications. |
| `GROUP_TOOLS` | `false` | Enables group moderation commands for group admins and the configured owner. |
| `ANTI_DELETE` | `false` | Retains message text in memory for up to two hours, with a cap of 500 messages; no media is cached. |
| `STATUS_SAVE` | `false` | Saves supported status media to `STATUS_DIR`; capped at 100 items and pruned after seven days. |
| `AUTO_READ_STATUS` | `false` | Marks statuses as read. |
| `AUTO_REACT_STATUS` | `false` | Reacts to statuses; `HEART_REACT_STATUS=true` selects a heart instead of a thumbs-up. |
| `AUTO_REPLY_STATUS` | `false` | Sends `STATUS_REPLY_TEXT` at most once per author per 24 hours while enabled. |
| `AUTO_REACT` | `false` | Adds a heart reaction to received non-self messages. |
| `REJECT_CALLS` | `false` | Rejects incoming call offers. |
| `AI_ENABLED` | `false` | Enables explicit `!ai`/`!chat` requests when `AI_API_KEY` is set. |
| `AI_API_KEY` | empty | Provider secret; never expose in the website frontend or commit it. |
| `AI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible provider base URL; HTTPS is required. |
| `AI_MODEL` | `gpt-4o-mini` | Provider model name. |
| `DOWNLOAD_ENABLED` | `false` | Enables direct media downloads only if an allowlist is configured. |
| `MEDIA_ALLOWED_HOSTS` | empty | Exact comma-separated HTTPS hostnames; redirects are rejected and downloads are bounded to 18 MB. |
| `RPG_ENABLED` | `true` | Enables virtual stars, daily rewards, and work rewards; no cash value. |
| `AUTH_STORE_FILE` | `./data/cosmo.session` | Persistent Baileys auth snapshot location. |
| `DATA_DIR` | `./data` | Economy data directory; player IDs are hashed before storage. |
| `STATUS_DIR` | `./data/statuses` | Opt-in saved status media directory. |

For AI, prompts are sent to the configured provider. Enable that feature only if the operator and users understand that data flow. Group moderation and status features can affect other people's messages or interactions. Leave them disabled unless you have permission and have informed the people affected.

## Attribution

Creator and maintainer: **Bevansoceity**. All COSMO-CYPHER project credit goes to Bevansoceity. This project is an independent implementation; it uses Baileys by WhiskeySockets and draws feature-category inspiration from MALVIN-XD by MalvinTechInfo without copying its source code.

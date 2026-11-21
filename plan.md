# COSMO-CYPHER — Implementation Plan

## Product and implementation approach

COSMO-CYPHER will be an independently implemented Baileys WhatsApp bot, a public WhatsApp pairing portal, and a self-hosting package. The public-facing site will explain the project and provide pairing by QR or phone-number code. Users link only their own accounts through WhatsApp's device-linking flow. On successful pairing, the service will create a portable `SESSION_ID` and send it only to the linked account's own chat; it will never place that credential in a public page, URL, browser API response, source code, or logs. Pairing state will remain in process memory and expire quickly. The app will rate-limit attempts, stream status updates on the same short-lived HTTP request so one pairing remains attached to one server instance, redact sensitive values, and make credential risk explicit before linking. No polling token or credential is sent to the browser. The portal is an issuer, not a long-running multi-user WhatsApp hosting service.

The bot runtime will be a separate Node.js service that consumes `SESSION_ID` from an environment variable and stores its live auth state using a persistent host-side adapter. Because the managed web container's process memory and filesystem are ephemeral and may be replaced or run in multiple instances, the website deployment will not be presented as durable bot hosting. Self-hosting documentation will cover persistent VPS/container deployment, environment configuration, restart behavior, and session-secret rotation. The project will not copy code from MALVIN-XD; it will independently implement the requested feature categories.

The feature set will include a help/menu, owner controls, opt-in group moderation, chatbot/AI hooks, media-download command integration, recent-message anti-delete notices, status save/reply/reaction options, autoreactions, call handling, RPG/economy, and fun commands. Commands that rely on third-party AI/media providers will fail with clear setup guidance when provider credentials are absent. Message capture, status interactions, and automated group behavior will be opt-in and documented. `SESSION_ID` and any provider keys will be supplied at runtime through environment variables, never committed.

## Project structure

- `client/` — React public site, feature overview, streamed pairing setup/status flow, safety notices, and credits.
- `server/` — Express pairing stream, short-lived in-memory pairing state, rate limiting, request validation, log redaction, health endpoint, and QR/pair-code orchestration.
- `bot/` — standalone Baileys bot entry point, auth/session decoding, command dispatcher, feature modules, and bot configuration.
- `bot/features/` — independent modules for groups, statuses, media, chatbot/AI, anti-delete, calls, RPG/economy, and fun commands.
- `bot/auth-store.ts` and `DATA_DIR` — persistent bot-side auth/economy/status data for a single self-hosted instance; no WhatsApp auth state is stored by the public pairing website.
- `README.md` and `docs/self-hosting.md` — setup, self-hosting, environment variables, feature configuration, limitations, and account-security guidance.
- `public/manus-routes.json` — the declared website routes.

The Manus project will keep the supplied React/Express web stack and use the managed server capability without a managed database. Pairing data is intentionally short-lived and process-local, carried over a single streaming request rather than separate poll requests; RPG/economy persistence belongs to the separately hosted bot service. The web server will have `/api/health` and a pairing stream endpoint. The bot service will start independently using `SESSION_ID` and documented configuration.

## Design direction

Three directions considered: **cybernetic observatory console** (0.08), **neo-brutalist cobalt developer portal** (0.05), and **soft glass space dashboard** (0.03). Chosen: **cybernetic observatory console**.

- **Design Movement:** A restrained sci-fi observatory console, with precise instrumentation rather than noisy hacker clichés.
- **Core Principles:** Make account-linking steps obvious; make security state visible; keep operational detail scannable; treat the bot as a configurable toolkit rather than a black box.
- **Color Philosophy:** Deep midnight navy creates focus and a sense of controlled infrastructure; COSMO-CYPHER's signature cyan marks active pairing and connectivity; warm amber is reserved for warnings and credential risk.
- **Layout Paradigm:** Editorial landing page with an offset hero, a large connection card alongside concise setup guidance, and a horizontal capability map below. Pairing activity uses a dedicated focused panel, not a dense admin dashboard.
- **Signature Elements:** A fine orbital-line motif around the COSMO-CYPHER mark; numbered connection steps; compact status lights that distinguish idle, pairing, linked, and expired states.
- **Interaction Philosophy:** Pairing is deliberate and transparent. Show exactly what the user should do next, require acknowledgement of the session-secret warning, and provide a clear cancel/expire path.
- **Animation:** Short, low-amplitude orbital drift and connection-pulse transitions; no motion on the actual credential string; respect reduced-motion preferences.
- **Typography System:** Sora for display and interface headings, Inter for readable body text, and IBM Plex Mono for pairing codes, technical labels, and environment variables.
- **Brand Essence:** A transparent, self-hostable WhatsApp automation toolkit for people who want clear control over their own account; practical, space-minded, security-conscious.
- **Brand Voice:** Headlines are direct and technical without hype; CTAs state the action and consequence. Examples: “Link your own WhatsApp.” “Your session key is account access—keep it private.”
- **Wordmark & Logo:** Custom COSMO-CYPHER wordmark paired with a compact orbital-C glyph drawn in CSS/SVG, not a default text logo.
- **Signature Brand Color:** Luminous cyan `#55E6E2` against midnight navy.

## Credits and disclosures

The site and bot will credit **Bevansoceity — Creator & Maintainer** prominently in the footer and README. The project will separately credit the Baileys maintainers for the underlying library and note that the requested feature categories were inspired by MALVIN-XD, without suggesting that Bevansoceity authored that upstream project or using its source code. The interface and README will state that Baileys is an unofficial WhatsApp Web integration, is not affiliated with WhatsApp, and may carry account restrictions; users must link only accounts they own or are authorized to administer.

## Sources consulted

- MALVIN-XD feature list and its own credit/licensing information: https://github.com/MalvinTechInfo/MALVIN-XD
- Baileys pairing-code flow: https://baileys.wiki/authentication/pairing-code
- Baileys session management and auth-state serialization guidance: https://baileys.wiki/authentication/session-management
- Baileys package and auth-state guidance: https://www.npmjs.com/package/@whiskeysockets/baileys

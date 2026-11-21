import { createHash, randomUUID } from "node:crypto";
import express, { type Response } from "express";
import makeWASocket, { Browsers, jidNormalizedUser } from "@whiskeysockets/baileys";
import pino from "pino";
import { createMemoryAuthState, encodeSessionId } from "../shared/baileys-session";

const PAIRING_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVE_PAIRINGS = 4;
const MAX_CREATES_PER_IP = 3;
const IP_WINDOW_MS = 10 * 60 * 1000;
const PHONE_COOLDOWN_MS = 30 * 60 * 1000;
const MAX_TRACKED_IPS = 2_000;
const MAX_TRACKED_PHONE_COOLDOWNS = 10_000;
const SESSION_MESSAGE_MAX = 45_000;

type PairMode = "qr" | "code";
type PairStatus = "starting" | "waiting" | "complete" | "failed" | "cancelled" | "expired";
type Socket = ReturnType<typeof makeWASocket>;
type SocketFactory = typeof makeWASocket;
type Pairing = {
  id: string;
  mode: PairMode;
  status: PairStatus;
  expiresAt: number;
  qr?: string;
  pairingCode?: string;
  phoneNumber?: string;
  socket?: Socket;
  response: Response;
  auth: ReturnType<typeof createMemoryAuthState>;
  pairCodeRequested: boolean;
  completing: boolean;
  timeout?: NodeJS.Timeout;
  heartbeat?: NodeJS.Timeout;
};

type PairingSnapshot = {
  status: PairStatus;
  mode: PairMode;
  expiresAt: number;
  qr?: string;
  pairingCode?: string;
  message?: string;
};

type PairingLimits = {
  maxTrackedIps: number;
  maxTrackedPhoneCooldowns: number;
};

const DEFAULT_PAIRING_LIMITS: PairingLimits = {
  maxTrackedIps: MAX_TRACKED_IPS,
  maxTrackedPhoneCooldowns: MAX_TRACKED_PHONE_COOLDOWNS,
};

const logger = pino({ level: "silent" });

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function setPrivateHeaders(res: Response) {
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

export function createPairingRouter(
  socketFactory: SocketFactory = makeWASocket,
  limits?: PairingLimits,
) {
  const configuredLimits = limits ?? DEFAULT_PAIRING_LIMITS;
  const pairings = new Map<string, Pairing>();
  const createAttempts = new Map<string, number[]>();
  const phoneCooldown = new Map<string, number>();
  const router = express.Router();

  function activeCount() {
    return [...pairings.values()].filter(pairing => ["starting", "waiting"].includes(pairing.status)).length;
  }

  function allowIpCreate(ip: string, now = Date.now()) {
    const tracked = createAttempts.has(ip);
    const recent = (createAttempts.get(ip) ?? []).filter(time => now - time < IP_WINDOW_MS);
    if (recent.length >= MAX_CREATES_PER_IP) {
      createAttempts.set(ip, recent);
      return "rate-limited" as const;
    }
    if (!tracked && createAttempts.size >= configuredLimits.maxTrackedIps) {
      for (const [key, times] of createAttempts) {
        if (times.every(time => now - time >= IP_WINDOW_MS)) createAttempts.delete(key);
        if (createAttempts.size < configuredLimits.maxTrackedIps) break;
      }
      if (createAttempts.size >= configuredLimits.maxTrackedIps) return "capacity" as const;
    }
    recent.push(now);
    createAttempts.set(ip, recent);
    return "allowed" as const;
  }

  function reservePhoneCooldown(phoneKey: string, now: number) {
    const existingExpiry = phoneCooldown.get(phoneKey);
    if (existingExpiry !== undefined && existingExpiry > now) return "cooldown" as const;
    if (existingExpiry !== undefined) phoneCooldown.delete(phoneKey);

    if (phoneCooldown.size >= configuredLimits.maxTrackedPhoneCooldowns) {
      for (const [key, expiresAt] of phoneCooldown) {
        if (expiresAt <= now) phoneCooldown.delete(key);
        if (phoneCooldown.size < configuredLimits.maxTrackedPhoneCooldowns) break;
      }
      if (phoneCooldown.size >= configuredLimits.maxTrackedPhoneCooldowns) return "capacity" as const;
    }

    phoneCooldown.set(phoneKey, now + PHONE_COOLDOWN_MS);
    return "allowed" as const;
  }

  function clearPairingSecrets(pairing: Pairing) {
    pairing.qr = undefined;
    pairing.pairingCode = undefined;
    pairing.phoneNumber = undefined;
    pairing.auth.wipe();
  }

  function snapshot(pairing: Pairing): PairingSnapshot {
    const result: PairingSnapshot = {
      status: pairing.status,
      mode: pairing.mode,
      expiresAt: pairing.expiresAt,
    };
    if (pairing.status === "waiting" && pairing.mode === "qr" && pairing.qr) result.qr = pairing.qr;
    if (pairing.status === "waiting" && pairing.mode === "code" && pairing.pairingCode) result.pairingCode = pairing.pairingCode;
    if (pairing.status === "complete") result.message = "Your session ID was sent to the linked account's own WhatsApp chat.";
    if (pairing.status === "failed") result.message = "Pairing could not finish or the private message could not be delivered. Start a new pairing.";
    if (pairing.status === "expired") result.message = "Pairing expired. Start again if you still want to link your account.";
    return result;
  }

  function emit(pairing: Pairing, state = snapshot(pairing)) {
    if (pairing.response.writableEnded || pairing.response.destroyed) return;
    pairing.response.write(`data: ${JSON.stringify(state)}\n\n`);
  }

  function stopSocket(pairing: Pairing) {
    const socket = pairing.socket;
    pairing.socket = undefined;
    if (socket) void socket.end(undefined).catch(() => undefined);
  }

  function cleanup(pairing: Pairing, endResponse: boolean) {
    if (pairing.timeout) clearTimeout(pairing.timeout);
    if (pairing.heartbeat) clearInterval(pairing.heartbeat);
    pairings.delete(pairing.id);
    if (endResponse && !pairing.response.writableEnded && !pairing.response.destroyed) pairing.response.end();
  }

  function finish(pairing: Pairing) {
    emit(pairing);
    cleanup(pairing, true);
  }

  function markFailed(pairing: Pairing) {
    if (["complete", "failed", "cancelled", "expired"].includes(pairing.status)) return;
    pairing.status = "failed";
    stopSocket(pairing);
    clearPairingSecrets(pairing);
    finish(pairing);
  }

  function expire(pairing: Pairing) {
    if (!["starting", "waiting"].includes(pairing.status)) return;
    pairing.status = "expired";
    stopSocket(pairing);
    clearPairingSecrets(pairing);
    finish(pairing);
  }

  async function deliverSession(pairing: Pairing) {
    if (pairing.completing || pairing.status !== "waiting" || !pairing.socket) return;
    pairing.completing = true;
    const socket = pairing.socket;

    try {
      const recipient = jidNormalizedUser(socket.user?.id);
      if (!recipient || !(recipient.endsWith("@s.whatsapp.net") || recipient.endsWith("@lid"))) {
        throw new Error("Linked account is unavailable");
      }
      const sessionId = encodeSessionId(pairing.auth.snapshot());
      if (sessionId.length > SESSION_MESSAGE_MAX) throw new Error("Session exceeds safe message size");

      const message = [
        "COSMO-CYPHER · PRIVATE SESSION ID",
        "This credential grants access to your linked WhatsApp session. Anyone who gets it can use that session.",
        "Do not forward or post it. Store it only as a secret environment variable named SESSION_ID.",
        "",
        `SESSION_ID=${sessionId}`,
        "",
        "If you did not request this, unlink the device in WhatsApp → Settings → Linked devices.",
      ].join("\n");

      await socket.sendMessage(recipient, { text: message });
      pairing.status = "complete";
      clearPairingSecrets(pairing);
      pairing.socket = undefined;
      finish(pairing);
      void socket.end(undefined).catch(() => undefined);
    } catch {
      markFailed(pairing);
    }
  }

  async function startPairing(pairing: Pairing) {
    try {
      const socket = socketFactory({
        auth: pairing.auth.state,
        browser: Browsers.ubuntu("COSMO-CYPHER"),
        logger,
        printQRInTerminal: false,
        syncFullHistory: false,
        markOnlineOnConnect: false,
      });
      pairing.socket = socket;

      socket.ev.on("creds.update", update => {
        Object.assign(pairing.auth.state.creds, update);
      });

      socket.ev.on("connection.update", update => {
        if (["cancelled", "expired", "failed", "complete"].includes(pairing.status)) return;
        if (update.qr && pairing.mode === "qr") {
          pairing.qr = update.qr;
          pairing.status = "waiting";
          emit(pairing);
        }
        if (update.qr && pairing.mode === "code" && !pairing.pairCodeRequested) {
          pairing.pairCodeRequested = true;
          const phoneNumber = pairing.phoneNumber;
          void socket.requestPairingCode(phoneNumber ?? "").then(code => {
            if (pairing.status !== "starting" && pairing.status !== "waiting") return;
            pairing.pairingCode = code;
            pairing.phoneNumber = undefined;
            pairing.status = "waiting";
            emit(pairing);
          }).catch(() => markFailed(pairing));
        }
        if (update.connection === "open") {
          pairing.status = "waiting";
          emit(pairing);
          void deliverSession(pairing);
        } else if (update.connection === "close" && !pairing.completing) {
          markFailed(pairing);
        }
      });
    } catch {
      markFailed(pairing);
    }
  }

  router.use((_req, res, next) => {
    setPrivateHeaders(res);
    next();
  });

  router.post("/", (req, res) => {
    const now = Date.now();
    const mode = req.body?.mode;
    const consent = req.body?.consent === true;
    const rawPhone = req.body?.phoneNumber;
    const ip = req.ip || "unknown";

    if (!consent || (mode !== "qr" && mode !== "code")) {
      return res.status(400).json({ error: "Choose a connection method and confirm the account-safety notice." });
    }
    if (mode === "code" && (typeof rawPhone !== "string" || !/^\d{7,15}$/.test(rawPhone))) {
      return res.status(400).json({ error: "Enter the phone number with country code, digits only." });
    }
    const ipDecision = allowIpCreate(ip, now);
    if (ipDecision === "rate-limited") {
      return res.status(429).json({ error: "Too many pairing attempts from this connection. Try again later." });
    }
    if (ipDecision === "capacity") {
      return res.status(429).json({ error: "The pairing service is temporarily at capacity. Try again later." });
    }
    if (activeCount() >= MAX_ACTIVE_PAIRINGS) {
      return res.status(429).json({ error: "Pairing is busy right now. Try again shortly." });
    }

    let phoneNumber: string | undefined;
    if (mode === "code") {
      phoneNumber = rawPhone as string;
      const phoneKey = digest(phoneNumber);
      const cooldownDecision = reservePhoneCooldown(phoneKey, now);
      if (cooldownDecision === "cooldown") {
        return res.status(429).json({ error: "A code was recently requested for that number. Try again later." });
      }
      if (cooldownDecision === "capacity") {
        return res.status(429).json({ error: "The pairing service is temporarily at capacity. Try again later." });
      }
    }

    const pairing: Pairing = {
      id: randomUUID(),
      mode,
      status: "starting",
      expiresAt: now + PAIRING_TTL_MS,
      phoneNumber,
      response: res,
      auth: createMemoryAuthState(),
      pairCodeRequested: false,
      completing: false,
    };

    pairings.set(pairing.id, pairing);
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.write(": connected\n\n");
    emit(pairing);

    pairing.heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(": keep-alive\n\n");
    }, 15_000);
    pairing.heartbeat.unref?.();
    pairing.timeout = setTimeout(() => expire(pairing), PAIRING_TTL_MS);
    pairing.timeout.unref?.();

    res.on("close", () => {
      if (res.writableEnded) return;
      if (pairing.timeout) clearTimeout(pairing.timeout);
      if (pairing.heartbeat) clearInterval(pairing.heartbeat);
      if (["starting", "waiting"].includes(pairing.status)) {
        pairing.status = "cancelled";
        stopSocket(pairing);
        clearPairingSecrets(pairing);
      }
      pairings.delete(pairing.id);
    });

    void startPairing(pairing);
  });

  return router;
}

export const pairingRouter = createPairingRouter();

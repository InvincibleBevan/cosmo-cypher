import "dotenv/config";
import makeWASocket, { Browsers, DisconnectReason } from "@whiskeysockets/baileys";
import pino from "pino";
import { loadBotAuth } from "./auth-store";
import { config } from "./config";
import { inspectAntiDelete } from "./features/anti-delete";
import { handleCommand } from "./commands";
import { handleStatus } from "./features/status";

const logger = pino({ level: "silent" });
const auth = await loadBotAuth();
let reconnectTimer: NodeJS.Timeout | undefined;
let reconnecting = false;

if (!auth.bundle.state.creds.registered) {
  console.error("No registered Baileys session found. Pair through the COSMO-CYPHER portal and set SESSION_ID, or supply a persisted auth file.");
  process.exit(1);
}

async function connect() {
  if (reconnecting) return;
  reconnecting = true;
  const socket = makeWASocket({
    auth: auth.bundle.state,
    browser: Browsers.ubuntu("COSMO-CYPHER"),
    logger,
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  socket.ev.on("creds.update", update => {
    Object.assign(auth.bundle.state.creds, update);
    void auth.persist().catch(() => console.error("Auth state could not be saved; check persistent storage permissions."));
  });
  socket.ev.on("messages.upsert", ({ messages }) => {
    void (async () => {
      for (const message of messages) {
        await inspectAntiDelete(socket, message);
        if (await handleStatus(socket, message)) continue;
        if (config.autoReact && !message.key.fromMe && message.key.remoteJid && message.key.id) {
          await socket.sendMessage(message.key.remoteJid, { react: { text: "❤️", key: message.key } }).catch(() => undefined);
        }
        await handleCommand(socket, message);
      }
    })().catch(() => undefined);
  });
  socket.ev.on("call", calls => {
    if (!config.rejectCalls) return;
    for (const call of calls) {
      if (call.status === "offer") void socket.rejectCall(call.id, call.from).catch(() => undefined);
    }
  });
  socket.ev.on("connection.update", update => {
    if (update.connection === "open") {
      reconnecting = false;
      console.log("COSMO-CYPHER connected. Sensitive auth values are not logged.");
    }
    if (update.connection === "close") {
      reconnecting = false;
      const status = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      if (status === DisconnectReason.loggedOut) {
        void auth.remove().catch(() => undefined);
        console.error("WhatsApp unlinked this session. Generate a new SESSION_ID to reconnect.");
        process.exitCode = 1;
        return;
      }
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = undefined;
          void connect();
        }, 3_000);
        reconnectTimer.unref?.();
      }
    }
  });
}

if (config.ownerNumber) console.log(`Owner controls enabled for the configured owner number (${config.ownerNumber.slice(-2).padStart(config.ownerNumber.length, "•")}).`);
await connect();

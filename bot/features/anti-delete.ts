import { proto, type WAMessage } from "@whiskeysockets/baileys";
import { config } from "../config";

type CachedMessage = { chat: string; sender: string; text: string; at: number };
const cache = new Map<string, CachedMessage>();
const MAX_CACHED = 500;
const TTL_MS = 2 * 60 * 60 * 1000;

function messageText(message: WAMessage) {
  return message.message?.conversation || message.message?.extendedTextMessage?.text || "";
}

export async function inspectAntiDelete(socket: any, message: WAMessage) {
  const protocol = message.message?.protocolMessage;
  if (config.antiDelete && protocol?.type === proto.Message.ProtocolMessage.Type.REVOKE && protocol.key?.id) {
    const saved = cache.get(protocol.key.id);
    if (saved && Date.now() - saved.at < TTL_MS) {
      await socket.sendMessage(saved.chat, {
        text: `A message was deleted. COSMO-CYPHER retained its text locally while anti-delete was enabled:\n\n${saved.text.slice(0, 1500)}`,
      }).catch(() => undefined);
    }
    cache.delete(protocol.key.id);
    return;
  }
  if (!config.antiDelete || message.key.fromMe || !message.key.id || !message.key.remoteJid) return;
  const text = messageText(message);
  if (!text) return;
  cache.set(message.key.id, {
    chat: message.key.remoteJid,
    sender: message.key.participant || message.key.remoteJid,
    text,
    at: Date.now(),
  });
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  for (const [id, item] of cache) if (Date.now() - item.at > TTL_MS) cache.delete(id);
}

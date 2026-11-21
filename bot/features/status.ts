import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { downloadMediaMessage, jidNormalizedUser, type WAMessage } from "@whiskeysockets/baileys";
import { config } from "../config";

const statusRoot = path.resolve(config.statusDir);
const allowedMime = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "audio/ogg", "audio/mpeg", "application/pdf"]);
const repliedTo = new Map<string, number>();
const STATUS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SAVED_STATUSES = 100;

async function pruneSavedStatuses(now = Date.now()) {
  let names: string[];
  try {
    names = await readdir(statusRoot);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }

  const records: Array<{ id: string; mtimeMs: number }> = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const id = name.slice(0, -5);
    if (!/^[0-9a-f-]{36}$/i.test(id)) continue;
    try {
      records.push({ id, mtimeMs: (await stat(path.join(statusRoot, name))).mtimeMs });
    } catch {
      // A concurrently removed record is already pruned.
    }
  }

  const expired = records.filter(item => now - item.mtimeMs > STATUS_RETENTION_MS);
  const keep = records.filter(item => now - item.mtimeMs <= STATUS_RETENTION_MS).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const excess = keep.slice(MAX_SAVED_STATUSES);
  const removeIds = new Set([...expired, ...excess].map(item => item.id));
  await Promise.all([...removeIds].flatMap(id => [
    unlink(path.join(statusRoot, `${id}.media`)).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }),
    unlink(path.join(statusRoot, `${id}.json`)).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }),
  ]));
}

function mediaInfo(message: WAMessage) {
  const content = message.message;
  const item = content?.imageMessage ?? content?.videoMessage ?? content?.audioMessage ?? content?.documentMessage;
  return item ? { mimeType: item.mimetype || "application/octet-stream" } : undefined;
}

export async function handleStatus(socket: any, message: WAMessage) {
  if (message.key.remoteJid !== "status@broadcast") return false;
  if (config.statusRead && message.key) await socket.readMessages([message.key]).catch(() => undefined);
  if (config.statusReact && message.key) {
    await socket.sendMessage("status@broadcast", {
      react: { text: config.statusHeart ? "❤️" : "👍", key: message.key },
    }).catch(() => undefined);
  }

  if (config.statusReply && config.statusReplyText) {
    const author = message.key.participant;
    if (author && author !== "status@broadcast") {
      const authorHash = createHash("sha256").update(jidNormalizedUser(author)).digest("hex");
      const ownJid = socket.user?.id ? jidNormalizedUser(socket.user.id) : "";
      if (!repliedTo.has(authorHash) && jidNormalizedUser(author) !== ownJid) {
        await socket.sendMessage(jidNormalizedUser(author), { text: config.statusReplyText }).catch(() => undefined);
        repliedTo.set(authorHash, Date.now());
      }
    }
    for (const [authorHash, at] of repliedTo) if (Date.now() - at > 24 * 60 * 60 * 1000) repliedTo.delete(authorHash);
  }

  if (!config.statusSave) return true;
  try {
    await pruneSavedStatuses();
    const details = mediaInfo(message);
    if (!details || !allowedMime.has(details.mimeType)) return true;
    const bytes = await downloadMediaMessage(message, "buffer", {});
    if (bytes.byteLength > 18 * 1024 * 1024) return true;
    await mkdir(statusRoot, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    await writeFile(path.join(statusRoot, `${id}.media`), bytes, { mode: 0o600 });
    await writeFile(path.join(statusRoot, `${id}.json`), JSON.stringify(details), { mode: 0o600 });
    await pruneSavedStatuses();
    const owner = config.ownerJid();
    if (owner) await socket.sendMessage(owner, { text: `Status saved locally. To send it to a chat, use !status-send ${id}. This feature is opt-in and may store someone else's temporary status.` }).catch(() => undefined);
  } catch {
    // Status media can expire or become unavailable; do not log message contents or identifiers.
  }
  return true;
}

export async function sendSavedStatus(socket: any, destination: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Use the saved status ID from the bot's private notification.");
  await pruneSavedStatuses();
  const [bytes, rawMeta] = await Promise.all([
    readFile(path.join(statusRoot, `${id}.media`)),
    readFile(path.join(statusRoot, `${id}.json`), "utf8"),
  ]);
  const meta = JSON.parse(rawMeta) as { mimeType: string };
  if (!allowedMime.has(meta.mimeType)) throw new Error("The saved media type is not supported.");
  if (meta.mimeType.startsWith("image/")) return socket.sendMessage(destination, { image: bytes, mimetype: meta.mimeType });
  if (meta.mimeType.startsWith("video/")) return socket.sendMessage(destination, { video: bytes, mimetype: meta.mimeType });
  if (meta.mimeType.startsWith("audio/")) return socket.sendMessage(destination, { audio: bytes, mimetype: meta.mimeType });
  return socket.sendMessage(destination, { document: bytes, mimetype: meta.mimeType, fileName: "saved-status.pdf" });
}

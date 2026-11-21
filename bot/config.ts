const truthy = new Set(["1", "true", "yes", "on"]);
const parseBool = (value: string | undefined, fallback = false) => value ? truthy.has(value.toLowerCase()) : fallback;

export const config = {
  prefix: process.env.PREFIX?.slice(0, 4) || "!",
  mode: process.env.MODE?.toLowerCase() === "public" ? "public" : "private",
  ownerNumber: (process.env.OWNER_NUMBER || "").replace(/\D/g, ""),
  ownerJid: () => {
    const digits = (process.env.OWNER_NUMBER || "").replace(/\D/g, "");
    return digits ? `${digits}@s.whatsapp.net` : "";
  },
  groupTools: parseBool(process.env.GROUP_TOOLS),
  antiDelete: parseBool(process.env.ANTI_DELETE),
  statusSave: parseBool(process.env.STATUS_SAVE),
  statusRead: parseBool(process.env.AUTO_READ_STATUS),
  statusReact: parseBool(process.env.AUTO_REACT_STATUS),
  statusHeart: parseBool(process.env.HEART_REACT_STATUS),
  statusReply: parseBool(process.env.AUTO_REPLY_STATUS),
  get statusReplyText() { return process.env.STATUS_REPLY_TEXT?.trim().slice(0, 300) || ""; },
  autoReact: parseBool(process.env.AUTO_REACT),
  rejectCalls: parseBool(process.env.REJECT_CALLS),
  aiEnabled: parseBool(process.env.AI_ENABLED),
  get aiApiKey() { return process.env.AI_API_KEY || ""; },
  get aiBaseUrl() { return process.env.AI_BASE_URL || "https://api.openai.com/v1"; },
  get aiModel() { return process.env.AI_MODEL || "gpt-4o-mini"; },
  downloadsEnabled: parseBool(process.env.DOWNLOAD_ENABLED),
  allowedMediaHosts: (process.env.MEDIA_ALLOWED_HOSTS || "").split(",").map(host => host.trim().toLowerCase()).filter(Boolean),
  rpgEnabled: parseBool(process.env.RPG_ENABLED, true),
  dataDir: process.env.DATA_DIR || "./data",
  statusDir: process.env.STATUS_DIR || "./data/statuses",
};

export function isOwner(jid: string | undefined | null) {
  if (!jid || !config.ownerNumber) return false;
  return jid.split("@")[0].split(":")[0].replace(/\D/g, "") === config.ownerNumber;
}

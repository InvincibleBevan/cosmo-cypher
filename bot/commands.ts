import { isJidGroup, jidNormalizedUser, type WAMessage } from "@whiskeysockets/baileys";
import { config, isOwner } from "./config";
import { answerWithAI } from "./features/ai";
import { economyCommand } from "./features/economy";
import { fetchDirectMedia } from "./features/media";
import { sendSavedStatus } from "./features/status";

const jokes = [
  "Why did the developer go broke? Because they used up all their cache.",
  "I told my bot to take a break. It said it was already running in the background.",
  "There are 10 kinds of people: those who understand binary and those who don't.",
];
const answers = ["Yes.", "No.", "Probably.", "Ask again after a restart.", "The stars say: maybe."];

function textOf(message: WAMessage) {
  return message.message?.conversation || message.message?.extendedTextMessage?.text || "";
}

function senderOf(message: WAMessage) {
  return message.key.participant || message.key.remoteJid || "";
}

async function canModerate(socket: any, chat: string, sender: string) {
  if (!isJidGroup(chat) || !config.groupTools) return false;
  if (isOwner(sender)) return true;
  const metadata = await socket.groupMetadata(chat);
  const participant = metadata.participants.find((entry: { id: string; admin?: string | null }) => jidNormalizedUser(entry.id) === jidNormalizedUser(sender));
  return participant?.admin === "admin" || participant?.admin === "superadmin";
}

async function mentionAction(socket: any, chat: string, message: WAMessage, action: "remove" | "promote" | "demote") {
  const mentions = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
  if (!mentions.length) return "Mention at least one group member.";
  await socket.groupParticipantsUpdate(chat, mentions, action);
  return `Group members ${action === "remove" ? "removed" : action === "promote" ? "promoted" : "demoted"}.`;
}

export async function handleCommand(socket: any, message: WAMessage) {
  const chat = message.key.remoteJid;
  if (!chat) return;
  const text = textOf(message).trim();
  if (!text.startsWith(config.prefix)) return;
  const sender = senderOf(message);
  if (message.key.fromMe && !isOwner(sender)) return;
  if (config.mode === "private" && !isOwner(sender)) return;
  const [rawCommand, ...args] = text.slice(config.prefix.length).trim().split(/\s+/);
  const command = (rawCommand || "").toLowerCase();
  const argument = args.join(" ");
  const reply = async (body: string) => socket.sendMessage(chat, { text: body }, { quoted: message });

  try {
    if (["menu", "help", "start"].includes(command)) {
      return reply([
        "COSMO-CYPHER · COMMAND MENU",
        "!ping · !about · !help",
        "!chat <message> / !ai <question> — optional provider; explicit prompts only",
        "!download <HTTPS file URL> — owner-configured host allowlist only",
        "!balance · !daily · !work — virtual stars only",
        "!joke · !coin · !8ball <question>",
        "Group admins: !kick / !promote / !demote @member, !delete (quote a message)",
        "Owner: !status-send <saved-id>",
        `Mode: ${config.mode} · Group tools: ${config.groupTools ? "on" : "off"} · Status save: ${config.statusSave ? "on" : "off"}`,
        `Auto-read: ${config.statusRead ? "on" : "off"} · Reactions: ${config.statusReact || config.autoReact ? "on" : "off"} · Anti-delete: ${config.antiDelete ? "on" : "off"}`,
        "Use only with accounts you own or are authorized to administer.",
      ].join("\n"));
    }
    if (command === "ping") return reply("COSMO-CYPHER is online.");
    if (command === "about") return reply("COSMO-CYPHER is an independently implemented Baileys bot. Creator & maintainer: Bevansoceity. Baileys is an unofficial WhatsApp Web integration.");
    if (["ai", "chat"].includes(command)) return reply(await answerWithAI(argument));
    if (["balance", "daily", "work"].includes(command)) return reply(await economyCommand(sender, command));
    if (command === "joke") return reply(jokes[Math.floor(Math.random() * jokes.length)]);
    if (command === "coin") return reply(Math.random() < 0.5 ? "Heads." : "Tails.");
    if (command === "8ball") return reply(argument ? answers[Math.floor(Math.random() * answers.length)] : "Ask a question after !8ball.");
    if (command === "status-send") {
      if (!isOwner(sender)) return reply("Only the configured owner can send saved status media.");
      await sendSavedStatus(socket, chat, args[0] || "");
      return;
    }
    if (["kick", "promote", "demote", "delete"].includes(command)) {
      if (!await canModerate(socket, chat, sender)) return reply("Group tools are off or you do not have admin permission.");
      if (!isJidGroup(chat)) return reply("This command works only in a group.");
      if (command === "delete") {
        const context = message.message?.extendedTextMessage?.contextInfo;
        const id = context?.stanzaId;
        if (!id) return reply("Quote the message you want to delete.");
        await socket.sendMessage(chat, { delete: { remoteJid: chat, id, participant: context.participant } });
        return;
      }
      const action = command === "kick" ? "remove" : command;
      return reply(await mentionAction(socket, chat, message, action as "remove" | "promote" | "demote"));
    }
    if (command === "download") {
      const media = await fetchDirectMedia(args[0] || "");
      const payload = media.mimeType.startsWith("image/")
        ? { image: media.bytes, mimetype: media.mimeType, caption: media.filename }
        : media.mimeType.startsWith("video/")
          ? { video: media.bytes, mimetype: media.mimeType, caption: media.filename }
          : media.mimeType.startsWith("audio/")
            ? { audio: media.bytes, mimetype: media.mimeType }
            : { document: media.bytes, mimetype: media.mimeType, fileName: media.filename };
      await socket.sendMessage(chat, payload, { quoted: message });
      return;
    }
    if (command === "settings") {
      if (!isOwner(sender)) return reply("Only the configured owner can view settings.");
      return reply(`Mode=${config.mode}; group tools=${config.groupTools}; status save=${config.statusSave}; auto-read=${config.statusRead}; status reply=${config.statusReply}; status reactions=${config.statusReact}; anti-delete=${config.antiDelete}; auto-react=${config.autoReact}; reject calls=${config.rejectCalls}; AI=${config.aiEnabled}; downloads=${config.downloadsEnabled}; RPG=${config.rpgEnabled}.`);
    }
  } catch (error) {
    const safeMessage = error instanceof Error && /^(Downloading is off|Provide a valid|That host|That destination|Only image|Files must|Use the saved|The saved media type|Group tools)/.test(error.message)
      ? error.message
      : "That action could not be completed. Check the bot's configuration and your permissions.";
    await reply(safeMessage).catch(() => undefined);
  }
}

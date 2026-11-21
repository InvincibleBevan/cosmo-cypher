import { afterEach, describe, expect, it, vi } from "vitest";
import type { WAMessage } from "@whiskeysockets/baileys";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("group command gates", () => {
  it("blocks the configured owner from moderation when group tools are off", async () => {
    vi.stubEnv("GROUP_TOOLS", "false");
    vi.stubEnv("MODE", "public");
    vi.stubEnv("OWNER_NUMBER", "15551234567");
    vi.resetModules();
    const { handleCommand } = await import("./commands");
    const chat = "120363000000000000@g.us";
    const message = {
      key: { remoteJid: chat, participant: "15551234567@s.whatsapp.net" },
      message: { conversation: "!kick" },
    } as unknown as WAMessage;
    const socket = {
      sendMessage: vi.fn(async () => ({})),
      groupMetadata: vi.fn(),
      groupParticipantsUpdate: vi.fn(),
    };

    await handleCommand(socket, message);

    expect(socket.groupMetadata).not.toHaveBeenCalled();
    expect(socket.groupParticipantsUpdate).not.toHaveBeenCalled();
    expect(socket.sendMessage).toHaveBeenCalledWith(
      chat,
      { text: "Group tools are off or you do not have admin permission." },
      { quoted: message },
    );
  });
});

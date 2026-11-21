import { EventEmitter } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import makeWASocket from "@whiskeysockets/baileys";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPairingRouter } from "./pairing";

type Socket = ReturnType<typeof makeWASocket>;

type Harness = {
  server: Server;
  url: string;
  close: () => Promise<void>;
};

async function startHarness(
  socketFactory: typeof makeWASocket,
  limits?: Parameters<typeof createPairingRouter>[1],
): Promise<Harness> {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "16kb" }));
  app.use("/api/pairings", createPairingRouter(socketFactory, limits));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${address.port}/api/pairings`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

function mockSocket() {
  const events = new EventEmitter();
  const socket = {
    ev: events,
    user: { id: "15551234567@s.whatsapp.net" },
    sendMessage: vi.fn(async () => ({})),
    end: vi.fn(async () => undefined),
    requestPairingCode: vi.fn(async () => "12345678"),
  } as unknown as Socket;
  return { events, socket };
}

const harnesses: Harness[] = [];
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(harness => harness.close()));
});

describe("pairing stream", () => {
  it("sends the session only to the linked account and never in the HTTP stream", async () => {
    const { events, socket } = mockSocket();
    const harness = await startHarness((() => socket) as typeof makeWASocket);
    harnesses.push(harness);

    const response = await fetch(harness.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "qr", consent: true }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    events.emit("connection.update", { connection: "open" });
    const stream = await response.text();
    expect(stream).toContain('"status":"complete"');
    expect(stream).not.toContain("SESSION_ID=");
    expect(stream).not.toContain("COSMO1.");

    const [recipient, payload] = vi.mocked(socket.sendMessage).mock.calls[0] as unknown as [string, { text: string }];
    expect(recipient).toBe("15551234567@s.whatsapp.net");
    expect(payload.text).toContain("SESSION_ID=COSMO1.");
    expect(payload.text).toContain("Store it only as a secret environment variable");
  });

  it("stops the temporary socket when a QR stream is cancelled", async () => {
    const { events, socket } = mockSocket();
    const harness = await startHarness((() => {
      queueMicrotask(() => events.emit("connection.update", { qr: "one-time-qr-payload" }));
      return socket;
    }) as typeof makeWASocket);
    harnesses.push(harness);

    const response = await fetch(harness.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "qr", consent: true }),
    });
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();

    let received = "";
    while (!received.includes("one-time-qr-payload")) {
      const { value, done } = await reader!.read();
      if (done) break;
      received += new TextDecoder().decode(value);
    }
    expect(received).toContain('"status":"waiting"');
    await reader!.cancel();
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(socket.end).toHaveBeenCalled();
  });

  it("rejects missing account-safety consent before opening a WhatsApp socket", async () => {
    const socketFactory = vi.fn(() => mockSocket().socket) as unknown as typeof makeWASocket;
    const harness = await startHarness(socketFactory);
    harnesses.push(harness);

    const response = await fetch(harness.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "qr", consent: false }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("confirm") });
    expect(vi.mocked(socketFactory)).not.toHaveBeenCalled();
  });

  it("fails closed when the bounded client-IP tracker is full", async () => {
    const socketFactory = vi.fn(() => { throw new Error("socket unavailable"); }) as unknown as typeof makeWASocket;
    const harness = await startHarness(socketFactory, { maxTrackedIps: 2, maxTrackedPhoneCooldowns: 20 });
    harnesses.push(harness);

    for (const ip of ["203.0.113.1", "203.0.113.2"]) {
      const response = await fetch(harness.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
        body: JSON.stringify({ mode: "qr", consent: true }),
      });
      expect(response.status).toBe(200);
      await response.text();
    }

    const response = await fetch(harness.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.3" },
      body: JSON.stringify({ mode: "qr", consent: true }),
    });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("temporarily at capacity") });
  });

  it("fails closed when the bounded phone cooldown tracker is full", async () => {
    const socketFactory = vi.fn(() => { throw new Error("socket unavailable"); }) as unknown as typeof makeWASocket;
    const harness = await startHarness(socketFactory, { maxTrackedIps: 10, maxTrackedPhoneCooldowns: 2 });
    harnesses.push(harness);

    for (const phoneNumber of ["15551234567", "15551234568"]) {
      const response = await fetch(harness.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
        body: JSON.stringify({ mode: "code", consent: true, phoneNumber }),
      });
      expect(response.status).toBe(200);
      await response.text();
    }

    const response = await fetch(harness.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
      body: JSON.stringify({ mode: "code", consent: true, phoneNumber: "15551234569" }),
    });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("temporarily at capacity") });
  });
});

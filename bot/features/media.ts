import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { config } from "../config";

const MAX_BYTES = 18 * 1024 * 1024;

function isPrivateAddress(address: string) {
  if (address.includes(":")) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith("::ffff:")) return isPrivateAddress(normalized.slice(7));
    return normalized === "::" || normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80:") || normalized.startsWith("ff") || normalized.startsWith("2001:db8:");
  }
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function readBounded(response: Response) {
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > MAX_BYTES) throw new Error("Files must be 18 MB or smaller.");
  if (!response.body) throw new Error("The media host returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error("Files must be 18 MB or smaller.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk)), total);
}

export async function fetchDirectMedia(rawUrl: string) {
  if (!config.downloadsEnabled || config.allowedMediaHosts.length === 0) {
    throw new Error("Downloading is off. The owner must set DOWNLOAD_ENABLED=true and MEDIA_ALLOWED_HOSTS.");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Provide a valid HTTPS link to a direct media file.");
  }
  if (url.protocol !== "https:" || url.username || url.password || !config.allowedMediaHosts.includes(url.hostname.toLowerCase())) {
    throw new Error("That host is not in the owner's HTTPS download allowlist.");
  }
  const addresses = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(entry => isPrivateAddress(entry.address))) throw new Error("That destination is not allowed.");

  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000), headers: { Accept: "image/*,video/*,audio/*,application/pdf" } });
  if (!response.ok) throw new Error("The media host did not return a file.");
  const mimeType = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
  if (!(mimeType.startsWith("image/") || mimeType.startsWith("video/") || mimeType.startsWith("audio/") || mimeType === "application/pdf")) {
    throw new Error("Only image, video, audio, and PDF files are supported.");
  }
  const bytes = await readBounded(response);
  if (!bytes.length) throw new Error("Files must be non-empty and 18 MB or smaller.");
  const filename = decodeURIComponent(url.pathname.split("/").pop() || "download")
    .replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80) || "download";
  return { bytes, mimeType, filename };
}

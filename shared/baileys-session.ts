import {
  BufferJSON,
  initAuthCreds,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from "@whiskeysockets/baileys";
import { gunzipSync, gzipSync } from "node:zlib";

const SESSION_PREFIX = "COSMO1.";
const MAX_SESSION_ID_CHARS = 120_000;
const MAX_SESSION_JSON_BYTES = 8 * 1024 * 1024;

type KeySnapshot = Record<string, Record<string, unknown>>;
export type AuthSnapshot = {
  version: 1;
  creds: AuthenticationCreds;
  keys: KeySnapshot;
};

export function createMemoryAuthState(
  initial?: Pick<AuthSnapshot, "creds" | "keys">,
  onChange?: () => void | Promise<void>,
) {
  const creds = initial?.creds ?? initAuthCreds();
  const buckets = new Map<string, Map<string, unknown>>();

  for (const [type, values] of Object.entries(initial?.keys ?? {})) {
    buckets.set(type, new Map(Object.entries(values ?? {})));
  }

  const keys: AuthenticationState["keys"] = {
    get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
      const bucket = buckets.get(String(type));
      const found: Record<string, unknown> = Object.create(null);
      for (const id of ids) {
        if (bucket?.has(id)) found[id] = bucket.get(id);
      }
      return found as Record<string, SignalDataTypeMap[T]>;
    },
    set: async data => {
      for (const [type, values] of Object.entries(data)) {
        if (!values) continue;
        let bucket = buckets.get(type);
        if (!bucket) {
          bucket = new Map<string, unknown>();
          buckets.set(type, bucket);
        }
        for (const [id, value] of Object.entries(values)) {
          if (value === null) bucket.delete(id);
          else bucket.set(id, value);
        }
      }
      await onChange?.();
    },
    clear: async () => {
      buckets.clear();
      await onChange?.();
    },
  };

  const state: AuthenticationState = { creds, keys };

  return {
    state,
    snapshot(): AuthSnapshot {
      const keySnapshot: KeySnapshot = Object.create(null);
      for (const [type, bucket] of buckets) {
        keySnapshot[type] = Object.fromEntries(bucket.entries());
      }
      return { version: 1, creds, keys: keySnapshot };
    },
    wipe() {
      buckets.clear();
      Object.assign(creds, initAuthCreds());
    },
  };
}

export function encodeSessionId(snapshot: AuthSnapshot): string {
  const json = JSON.stringify(snapshot, BufferJSON.replacer);
  const compressed = gzipSync(Buffer.from(json, "utf8"), { level: 9 });
  return `${SESSION_PREFIX}${compressed.toString("base64url")}`;
}

export function decodeSessionId(sessionId: string): AuthSnapshot {
  if (typeof sessionId !== "string" || sessionId.length > MAX_SESSION_ID_CHARS) {
    throw new Error("Invalid session ID length");
  }
  if (!sessionId.startsWith(SESSION_PREFIX)) throw new Error("Unsupported session ID format");

  const encoded = sessionId.slice(SESSION_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error("Invalid session ID encoding");

  const compressed = Buffer.from(encoded, "base64url");
  const json = gunzipSync(compressed, { maxOutputLength: MAX_SESSION_JSON_BYTES }).toString("utf8");
  const parsed = JSON.parse(json, BufferJSON.reviver) as Partial<AuthSnapshot>;
  if (parsed.version !== 1 || !parsed.creds || !parsed.keys || typeof parsed.keys !== "object") {
    throw new Error("Invalid session payload");
  }
  return parsed as AuthSnapshot;
}

import { describe, expect, it } from "vitest";
import { createMemoryAuthState, decodeSessionId, encodeSessionId } from "./baileys-session";

describe("COSMO-CYPHER session serialization", () => {
  it("round-trips a Baileys auth snapshot through the portable session format", () => {
    const auth = createMemoryAuthState();
    const original = auth.snapshot();
    const encoded = encodeSessionId(original);

    expect(encoded.startsWith("COSMO1.")).toBe(true);
    expect(decodeSessionId(encoded)).toEqual(original);
  });

  it("rejects unsupported, malformed, and oversized session IDs", () => {
    expect(() => decodeSessionId("not-a-session")).toThrow("Unsupported session ID format");
    expect(() => decodeSessionId("COSMO1.not-valid-gzip")).toThrow();
    expect(() => decodeSessionId(`COSMO1.${"A".repeat(120_001)}`)).toThrow("Invalid session ID length");
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { decryptTokens, encryptTokens, stateHash, TikTokSocialError } from "../../lib/server/tiktok-social-oauth";

describe("TikTok Social MCP OAuth security helpers", () => {
  beforeEach(() => {
    process.env.TIKTOK_SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.from("elite-ng-tiktok-social-token-key-32").toString("base64");
  });

  it("hashes OAuth state deterministically without storing the raw state", () => {
    const state = "high-entropy-oauth-state";
    expect(stateHash(state)).toBe(stateHash(state));
    expect(stateHash(state)).not.toBe(state);
    expect(stateHash(state)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("round-trips OAuth credentials through AES-256-GCM encryption", () => {
    const tokens = { access_token: "access-secret", refresh_token: "refresh-secret", client_id: "dcr-client" };
    const encrypted = encryptTokens(tokens);
    expect(encrypted.token_ciphertext).not.toContain("access-secret");
    expect(decryptTokens(encrypted)).toEqual(tokens);
  });

  it("rejects credentials encrypted with a different key", () => {
    const encrypted = encryptTokens({ access_token: "secret" });
    process.env.TIKTOK_SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.from("different-tiktok-social-key-32-byte").toString("base64");
    expect(() => decryptTokens(encrypted)).toThrow(TikTokSocialError);
  });
});

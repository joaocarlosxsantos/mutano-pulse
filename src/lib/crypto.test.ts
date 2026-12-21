import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

const TEST_HEX_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_BASE64_KEY = crypto.randomBytes(32).toString("base64");

describe("crypto AES-256-GCM", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("encrypts and decrypts roundtrip with hex key and AAD", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", TEST_HEX_KEY);
    const encoded = encryptSecret("super-secret-bearer-token", "site_123");

    expect(encoded.startsWith("v1.")).toBe(true);
    expect(encoded.split(".")).toHaveLength(4);
    expect(decryptSecret(encoded, "site_123")).toBe(
      "super-secret-bearer-token",
    );
  });

  it("accepts 32-byte base64 APP_ENCRYPTION_KEY", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", TEST_BASE64_KEY);
    const encoded = encryptSecret("token-base64", "site_abc");
    expect(decryptSecret(encoded, "site_abc")).toBe("token-base64");
  });

  it("fails on AAD mismatch", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", TEST_HEX_KEY);
    const encoded = encryptSecret("my-secret", "site_1");

    expect(() => decryptSecret(encoded, "site_2")).toThrow();
  });

  it("fails on tampered ciphertext or authTag", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", TEST_HEX_KEY);
    const encoded = encryptSecret("my-secret", "site_1");
    const parts = encoded.split(".");
    const tamperedCipher =
      parts[3].slice(0, -1) + (parts[3].endsWith("A") ? "B" : "A");
    const tampered = [parts[0], parts[1], parts[2], tamperedCipher].join(".");

    expect(() => decryptSecret(tampered, "site_1")).toThrow();
  });

  it("fails closed when APP_ENCRYPTION_KEY is missing or invalid", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", "");
    expect(() => encryptSecret("secret", "site_1")).toThrow(
      /APP_ENCRYPTION_KEY/,
    );

    vi.stubEnv("APP_ENCRYPTION_KEY", "short-invalid-key");
    expect(() => encryptSecret("secret", "site_1")).toThrow(
      /APP_ENCRYPTION_KEY/,
    );
  });
});

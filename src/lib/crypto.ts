import crypto from "node:crypto";

const ENVELOPE_PREFIX = "v1";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const KEY_LENGTH_BYTES = 32;
const HEX_64_RE = /^[0-9a-fA-F]{64}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function getEncryptionKey(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY?.trim() ?? "";
  if (!raw) {
    throw new Error("APP_ENCRYPTION_KEY is not configured.");
  }

  if (HEX_64_RE.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  const base64Buf = Buffer.from(raw, "base64");
  if (
    base64Buf.length === KEY_LENGTH_BYTES &&
    base64Buf.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")
  ) {
    return base64Buf;
  }

  throw new Error(
    "APP_ENCRYPTION_KEY must be 64 hex chars or 32 bytes base64.",
  );
}

export function encryptSecret(plaintext: string, aad: string): string {
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new Error("Plaintext secret must be a non-empty string.");
  }
  if (typeof aad !== "string" || aad.length === 0) {
    throw new Error("AAD must be a non-empty string.");
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptSecret(encoded: string, aad: string): string {
  if (typeof encoded !== "string" || encoded.length === 0) {
    throw new Error("Encrypted secret must be a non-empty string.");
  }
  if (typeof aad !== "string" || aad.length === 0) {
    throw new Error("AAD must be a non-empty string.");
  }

  const parts = encoded.split(".");
  if (parts.length !== 4) {
    throw new Error("Invalid encrypted secret format.");
  }

  const [prefix, ivB64Url, tagB64Url, ciphertextB64Url] = parts;
  if (
    prefix !== ENVELOPE_PREFIX ||
    !BASE64URL_RE.test(ivB64Url) ||
    !BASE64URL_RE.test(tagB64Url) ||
    !BASE64URL_RE.test(ciphertextB64Url)
  ) {
    throw new Error("Invalid encrypted secret envelope.");
  }

  const iv = Buffer.from(ivB64Url, "base64url");
  const tag = Buffer.from(tagB64Url, "base64url");
  const ciphertext = Buffer.from(ciphertextB64Url, "base64url");

  if (iv.length !== IV_LENGTH_BYTES || tag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Invalid encrypted secret parameters.");
  }

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}

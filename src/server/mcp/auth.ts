import crypto from "node:crypto";

export const MCP_TOKEN_MIN_LENGTH = 32;

const PLACEHOLDER_RE =
  /^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i;

export type McpAuthResult =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "missing_token" | "invalid_token" };

export function isUsableMcpToken(token: string): boolean {
  return token.length >= MCP_TOKEN_MIN_LENGTH && !PLACEHOLDER_RE.test(token);
}

// Fail closed: an unset, short or placeholder PULSE_MCP_TOKEN rejects every request.
export function authenticateMcpRequest(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): McpAuthResult {
  const expected = env.PULSE_MCP_TOKEN?.trim() ?? "";
  if (!isUsableMcpToken(expected)) {
    return { ok: false, reason: "not_configured" };
  }

  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) {
    return { ok: false, reason: "missing_token" };
  }

  const provided = Buffer.from(match[1], "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (provided.length !== expectedBuf.length) {
    return { ok: false, reason: "invalid_token" };
  }

  return crypto.timingSafeEqual(provided, expectedBuf)
    ? { ok: true }
    : { ok: false, reason: "invalid_token" };
}

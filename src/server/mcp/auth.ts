import crypto from "node:crypto";
import { hasDatabaseUrl } from "@/db";
import { verifyDbMcpToken } from "@/server/mcp/tokens";

export const MCP_TOKEN_MIN_LENGTH = 32;

const PLACEHOLDER_RE =
  /^(change-me|replace-with|your[-_]|troque-por|exemplo|example|placeholder)/i;

export type McpAuthResult =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "missing_token" | "invalid_token" };

export function isUsableMcpToken(token: string): boolean {
  return token.length >= MCP_TOKEN_MIN_LENGTH && !PLACEHOLDER_RE.test(token);
}

function matchesEnvToken(provided: string, expected: string): boolean {
  if (!isUsableMcpToken(expected)) {
    return false;
  }
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  return (
    providedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(providedBuf, expectedBuf)
  );
}

// Aceita o PULSE_MCP_TOKEN (legado/bootstrap) ou um token ativo no banco.
// Fail closed: sem token válido em nenhuma fonte, a requisição é rejeitada.
export async function authenticateMcpRequest(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): Promise<McpAuthResult> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) {
    return { ok: false, reason: "missing_token" };
  }
  const provided = match[1];

  const envToken = env.PULSE_MCP_TOKEN?.trim() ?? "";
  if (matchesEnvToken(provided, envToken)) {
    return { ok: true };
  }

  if (await verifyDbMcpToken(provided)) {
    return { ok: true };
  }

  if (!isUsableMcpToken(envToken) && !hasDatabaseUrl()) {
    return { ok: false, reason: "not_configured" };
  }
  return { ok: false, reason: "invalid_token" };
}

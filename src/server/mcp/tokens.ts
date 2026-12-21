import crypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, hasDatabaseUrl } from "@/db";
import { mcpTokens } from "@/db/schema";

export const MCP_TOKEN_PREFIX = "mp_mcp_";
export const MCP_TOKEN_DISPLAY_PREFIX_LENGTH = 12;

export interface McpTokenRecord {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface CreatedMcpToken extends McpTokenRecord {
  /** Valor bruto, exibido uma única vez. Nunca persistido. */
  token: string;
}

export function generateRawMcpToken(): string {
  return `${MCP_TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashMcpToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function toRecord(row: typeof mcpTokens.$inferSelect): McpTokenRecord {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  };
}

export async function listMcpTokens(): Promise<McpTokenRecord[]> {
  const rows = await getDb()
    .select()
    .from(mcpTokens)
    .orderBy(desc(mcpTokens.createdAt));
  return rows.map(toRecord);
}

export async function createMcpToken(input: {
  name: string;
  createdByAdminId: string;
}): Promise<CreatedMcpToken> {
  const token = generateRawMcpToken();
  const id = `mcptok_${crypto.randomBytes(12).toString("hex")}`;
  const tokenPrefix = token.slice(0, MCP_TOKEN_DISPLAY_PREFIX_LENGTH);

  const [row] = await getDb()
    .insert(mcpTokens)
    .values({
      id,
      name: input.name,
      tokenPrefix,
      tokenHash: hashMcpToken(token),
      createdByAdminId: input.createdByAdminId,
    })
    .returning();

  return { ...toRecord(row), token };
}

/** Marca como revogado. Devolve false se o id não existe ou já estava revogado. */
export async function revokeMcpToken(id: string): Promise<boolean> {
  const updated = await getDb()
    .update(mcpTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(mcpTokens.id, id), isNull(mcpTokens.revokedAt)))
    .returning({ id: mcpTokens.id });
  return updated.length > 0;
}

/**
 * Valida um token bruto contra o banco. Falha fechado: qualquer erro de banco
 * (ou banco não configurado) devolve false, nunca lança.
 */
export async function verifyDbMcpToken(rawToken: string): Promise<boolean> {
  if (!rawToken.startsWith(MCP_TOKEN_PREFIX) || !hasDatabaseUrl()) {
    return false;
  }

  try {
    const db = getDb();
    const rows = await db
      .select({ id: mcpTokens.id })
      .from(mcpTokens)
      .where(
        and(
          eq(mcpTokens.tokenHash, hashMcpToken(rawToken)),
          isNull(mcpTokens.revokedAt),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) {
      return false;
    }

    try {
      await db
        .update(mcpTokens)
        .set({ lastUsedAt: new Date() })
        .where(eq(mcpTokens.id, row.id));
    } catch {
      // Falha ao registrar uso não deve negar nem liberar a requisição.
    }
    return true;
  } catch (err) {
    console.error(
      "[mcp-tokens] verify failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return false;
  }
}

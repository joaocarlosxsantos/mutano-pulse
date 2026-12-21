import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  hasUrl: true,
  selectRows: [] as unknown[],
  updateRows: [] as unknown[],
  insertRows: [] as unknown[],
  insertValues: [] as Record<string, unknown>[],
  throwOnSelect: false,
  throwOnUpdate: false,
  whereArgs: [] as unknown[],
}));

vi.mock("@/db", () => {
  const fakeDb = {
    select: () => ({
      from: () => ({
        orderBy: async () => state.selectRows,
        where: (cond: unknown) => {
          state.whereArgs.push(cond);
          return {
            limit: async () => {
              if (state.throwOnSelect) throw new Error("connection refused");
              return state.selectRows;
            },
          };
        },
      }),
    }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        state.insertValues.push(v);
        return { returning: async () => state.insertRows };
      },
    }),
    update: () => ({
      set: () => ({
        where: (cond: unknown) => {
          state.whereArgs.push(cond);
          if (state.throwOnUpdate) {
            return Promise.reject(new Error("update failed"));
          }
          return Object.assign(Promise.resolve(state.updateRows), {
            returning: async () => state.updateRows,
          });
        },
      }),
    }),
  };
  return {
    hasDatabaseUrl: () => state.hasUrl,
    getDb: () => fakeDb,
  };
});

import { PgDialect } from "drizzle-orm/pg-core";
import { authenticateMcpRequest } from "./auth";
import {
  MCP_TOKEN_PREFIX,
  createMcpToken,
  generateRawMcpToken,
  hashMcpToken,
  revokeMcpToken,
  verifyDbMcpToken,
} from "./tokens";

const dialect = new PgDialect();

function render(cond: unknown): string {
  return dialect.sqlToQuery(cond as Parameters<PgDialect["sqlToQuery"]>[0]).sql;
}

function bearer(token: string): Request {
  return new Request("http://localhost/api/mcp", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

describe("generateRawMcpToken / hashMcpToken", () => {
  it("gera token com prefixo e pelo menos 32 caracteres, sem repetição", () => {
    const a = generateRawMcpToken();
    const b = generateRawMcpToken();
    expect(a.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).not.toBe(b);
  });

  it("hash é SHA-256 em hex (64 chars) e determinístico", () => {
    const token = generateRawMcpToken();
    const hash = hashMcpToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashMcpToken(token));
    expect(hash).toBe(crypto.createHash("sha256").update(token).digest("hex"));
    expect(hash).not.toContain(token);
  });
});

describe("tokens persistidos", () => {
  beforeEach(() => {
    state.hasUrl = true;
    state.selectRows = [];
    state.updateRows = [];
    state.insertRows = [];
    state.insertValues = [];
    state.throwOnSelect = false;
    state.throwOnUpdate = false;
    state.whereArgs = [];
  });

  it("token do banco ativo é aceito e a consulta filtra revogados", async () => {
    const token = generateRawMcpToken();
    state.selectRows = [{ id: "mcptok_1" }];
    state.updateRows = [{ id: "mcptok_1" }];

    expect(await verifyDbMcpToken(token)).toBe(true);

    const sqlText = render(state.whereArgs[0]);
    expect(sqlText).toContain("token_hash");
    expect(sqlText).toContain("revoked_at");
    expect(sqlText).toContain("is null");
  });

  it("token revogado (ou inexistente) é rejeitado", async () => {
    state.selectRows = [];
    expect(await verifyDbMcpToken(generateRawMcpToken())).toBe(false);
  });

  it("token sem o prefixo ou sem banco configurado é rejeitado sem consultar", async () => {
    state.selectRows = [{ id: "mcptok_1" }];
    expect(await verifyDbMcpToken("x".repeat(40))).toBe(false);

    state.hasUrl = false;
    expect(await verifyDbMcpToken(generateRawMcpToken())).toBe(false);
    expect(state.whereArgs).toHaveLength(0);
  });

  it("erro de banco na verificação falha fechado sem lançar", async () => {
    state.throwOnSelect = true;
    await expect(verifyDbMcpToken(generateRawMcpToken())).resolves.toBe(false);
  });

  it("falha ao registrar lastUsedAt não nega a requisição", async () => {
    state.selectRows = [{ id: "mcptok_1" }];
    state.throwOnUpdate = true;
    await expect(verifyDbMcpToken(generateRawMcpToken())).resolves.toBe(true);
  });

  it("createMcpToken devolve o valor bruto uma vez e persiste só o hash", async () => {
    state.insertRows = [
      {
        id: "mcptok_abc",
        name: "Claude",
        tokenPrefix: "mp_mcp_xxxxx",
        createdAt: new Date("2026-12-21T12:00:00Z"),
        lastUsedAt: null,
        revokedAt: null,
      },
    ];
    const created = await createMcpToken({
      name: "Claude",
      createdByAdminId: "adm_1",
    });
    expect(created.token.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(created.id).toBe("mcptok_abc");

    const stored = state.insertValues[0];
    expect(stored.tokenHash).toBe(hashMcpToken(created.token));
    expect(stored.tokenPrefix).toBe(created.token.slice(0, 12));
    expect(JSON.stringify(stored)).not.toContain(created.token);
  });

  it("revokeMcpToken devolve false quando nada foi atualizado", async () => {
    state.updateRows = [];
    expect(await revokeMcpToken("mcptok_missing")).toBe(false);
    state.updateRows = [{ id: "mcptok_1" }];
    expect(await revokeMcpToken("mcptok_1")).toBe(true);
  });
});

describe("authenticateMcpRequest (token de ambiente + banco)", () => {
  const ENV_TOKEN = "Qz7".repeat(12);

  beforeEach(() => {
    state.hasUrl = true;
    state.selectRows = [];
    state.updateRows = [];
    state.throwOnSelect = false;
    state.throwOnUpdate = false;
  });

  it("PULSE_MCP_TOKEN continua válido (compatibilidade)", async () => {
    const result = await authenticateMcpRequest(bearer(ENV_TOKEN), {
      PULSE_MCP_TOKEN: ENV_TOKEN,
    } as unknown as NodeJS.ProcessEnv);
    expect(result).toEqual({ ok: true });
  });

  it("token de banco válido autentica mesmo sem PULSE_MCP_TOKEN", async () => {
    state.selectRows = [{ id: "mcptok_1" }];
    state.updateRows = [{ id: "mcptok_1" }];
    const result = await authenticateMcpRequest(
      bearer(generateRawMcpToken()),
      {} as unknown as NodeJS.ProcessEnv,
    );
    expect(result).toEqual({ ok: true });
  });

  it("sem header Authorization devolve missing_token", async () => {
    const result = await authenticateMcpRequest(
      new Request("http://localhost/api/mcp"),
      { PULSE_MCP_TOKEN: ENV_TOKEN } as unknown as NodeJS.ProcessEnv,
    );
    expect(result).toEqual({ ok: false, reason: "missing_token" });
  });

  it("sem PULSE_MCP_TOKEN e sem banco falha fechado (not_configured)", async () => {
    state.hasUrl = false;
    const result = await authenticateMcpRequest(
      bearer(generateRawMcpToken()),
      {} as unknown as NodeJS.ProcessEnv,
    );
    expect(result).toEqual({ ok: false, reason: "not_configured" });
  });

  it("token desconhecido com banco configurado devolve invalid_token", async () => {
    const result = await authenticateMcpRequest(
      bearer(generateRawMcpToken()),
      { PULSE_MCP_TOKEN: ENV_TOKEN } as unknown as NodeJS.ProcessEnv,
    );
    expect(result).toEqual({ ok: false, reason: "invalid_token" });
  });

  it("PULSE_MCP_TOKEN com placeholder não autentica", async () => {
    const placeholder = `change-me-${"a".repeat(30)}`;
    const result = await authenticateMcpRequest(bearer(placeholder), {
      PULSE_MCP_TOKEN: placeholder,
    } as unknown as NodeJS.ProcessEnv);
    expect(result.ok).toBe(false);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/rate-limit", () => ({
  checkSharedRateLimit: vi.fn(),
  recordSharedFailure: vi.fn(),
  extractClientIp: vi.fn(() => "203.0.113.7"),
  hashIpShort: vi.fn(() => "hash123"),
}));

// Sem banco nos testes de rota: só o PULSE_MCP_TOKEN de ambiente é avaliado.
vi.mock("@/server/mcp/tokens", () => ({
  verifyDbMcpToken: vi.fn(async () => false),
}));

vi.mock("@/server/mcp/server", () => ({
  handleMcpJsonRpcRequest: vi.fn(),
  getMcpServerMetadata: vi.fn(() => ({ name: "pulse", tools: [] })),
}));

import {
  checkSharedRateLimit,
  recordSharedFailure,
} from "@/server/rate-limit";
import {
  handleMcpJsonRpcRequest,
  getMcpServerMetadata,
} from "@/server/mcp/server";
import { DELETE, GET, POST } from "./route";

// Token de teste gerado em tempo de execução (sem segredo literal no repo).
const TOKEN = "Qz7".repeat(12); // 36 chars, sem placeholder

function req(
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
) {
  return new Request("http://localhost/api/mcp", {
    method: init.method ?? "POST",
    headers: init.headers,
    body: init.body,
  });
}

function authed(extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${TOKEN}`, ...extra };
}

const VALID_BODY = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });

describe("/api/mcp", () => {
  beforeEach(() => {
    vi.stubEnv("PULSE_MCP_TOKEN", TOKEN);
    vi.mocked(checkSharedRateLimit).mockResolvedValue({
      allowed: true,
      resetAt: new Date(Date.now() + 60_000),
    } as never);
    vi.mocked(recordSharedFailure).mockResolvedValue(undefined as never);
    vi.mocked(handleMcpJsonRpcRequest).mockResolvedValue({
      kind: "response",
      status: 200,
      body: { jsonrpc: "2.0", id: 1, result: {} },
    } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  describe("autenticação", () => {
    it("sem header Authorization devolve 401 -32001 e no-store", async () => {
      const res = await POST(req({ body: VALID_BODY }));
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
      const json = await res.json();
      expect(json.error.code).toBe(-32001);
      expect(handleMcpJsonRpcRequest).not.toHaveBeenCalled();
    });

    it("token errado devolve 401", async () => {
      const res = await POST(
        req({
          body: VALID_BODY,
          headers: { Authorization: `Bearer ${"x".repeat(36)}` },
        }),
      );
      expect(res.status).toBe(401);
    });

    it("token configurado curto demais falha fechado (401)", async () => {
      vi.stubEnv("PULSE_MCP_TOKEN", "curto");
      const res = await POST(
        req({ body: VALID_BODY, headers: { Authorization: "Bearer curto" } }),
      );
      expect(res.status).toBe(401);
    });

    it("token com placeholder falha fechado (401)", async () => {
      const placeholder = `change-me-${"a".repeat(30)}`;
      vi.stubEnv("PULSE_MCP_TOKEN", placeholder);
      const res = await POST(
        req({
          body: VALID_BODY,
          headers: { Authorization: `Bearer ${placeholder}` },
        }),
      );
      expect(res.status).toBe(401);
    });

    it("GET e DELETE também exigem autenticação", async () => {
      expect((await GET(req({ method: "GET" }))).status).toBe(401);
      expect((await DELETE(req({ method: "DELETE" }))).status).toBe(401);
    });

    it("token válido passa pela autenticação", async () => {
      const res = await POST(req({ body: VALID_BODY, headers: authed() }));
      expect(res.status).toBe(200);
    });
  });

  describe("rate limit", () => {
    it("quando excedido devolve 429 -32029 com Retry-After", async () => {
      vi.mocked(checkSharedRateLimit).mockResolvedValue({
        allowed: false,
        resetAt: new Date(Date.now() + 30_000),
      } as never);
      const res = await POST(req({ body: VALID_BODY, headers: authed() }));
      expect(res.status).toBe(429);
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect((await res.json()).error.code).toBe(-32029);
      expect(handleMcpJsonRpcRequest).not.toHaveBeenCalled();
    });

    it("chave usa o IP com hash e registra a requisição", async () => {
      await POST(req({ body: VALID_BODY, headers: authed() }));
      expect(checkSharedRateLimit).toHaveBeenCalledWith(
        "mcp:pulse:hash123",
        60,
        60_000,
      );
      expect(recordSharedFailure).toHaveBeenCalledWith(
        "mcp:pulse:hash123",
        60_000,
      );
    });
  });

  describe("corpo", () => {
    it("corpo acima de 16 KiB devolve 413 -32600", async () => {
      const big = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", pad: "a".repeat(17 * 1024) });
      const res = await POST(req({ body: big, headers: authed() }));
      expect(res.status).toBe(413);
      expect((await res.json()).error.code).toBe(-32600);
      expect(handleMcpJsonRpcRequest).not.toHaveBeenCalled();
    });

    it("JSON inválido devolve 400 -32700", async () => {
      const res = await POST(req({ body: "{nao-json", headers: authed() }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe(-32700);
    });

    it("notificação devolve 202 sem corpo", async () => {
      vi.mocked(handleMcpJsonRpcRequest).mockResolvedValue({
        kind: "notification",
      } as never);
      const res = await POST(
        req({
          body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
          headers: authed(),
        }),
      );
      expect(res.status).toBe(202);
      expect(await res.text()).toBe("");
    });
  });

  describe("métodos", () => {
    it("GET sem SSE devolve metadados com 200", async () => {
      const res = await GET(req({ method: "GET", headers: authed({ Accept: "application/json" }) }));
      expect(res.status).toBe(200);
      expect(getMcpServerMetadata).toHaveBeenCalled();
    });

    it("GET com Accept text/event-stream devolve 405 e Allow", async () => {
      const res = await GET(
        req({ method: "GET", headers: authed({ Accept: "text/event-stream" }) }),
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST, DELETE");
    });

    it("DELETE devolve ok", async () => {
      const res = await DELETE(req({ method: "DELETE", headers: authed() }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    });
  });
});

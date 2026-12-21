import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));
vi.mock("@/db", () => ({ hasDatabaseUrl: vi.fn(() => false), getDb: vi.fn() }));
vi.mock("@/db/schema", () => ({ sites: {} }));
vi.mock("@/server/dashboard/metrics", () => ({
  getOverviewDashboardMetrics: vi.fn(),
  getSiteDashboardMetrics: vi.fn(),
}));
vi.mock("@/server/sites/service", () => ({ listSitesForAdmin: vi.fn() }));
vi.mock("@/server/sites/snapshot", () => ({
  fetchAndCacheSiteSnapshot: vi.fn(),
}));
vi.mock("@/server/sites/health-check", () => ({ runSiteHealthCheck: vi.fn() }));

import {
  getOverviewDashboardMetrics,
  getSiteDashboardMetrics,
} from "@/server/dashboard/metrics";
import { listSitesForAdmin } from "@/server/sites/service";
import {
  MCP_CAPABILITIES,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_INFO,
  handleMcpJsonRpcRequest,
} from "./server";

type RpcBody = {
  id: unknown;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
};

async function rpc(payload: unknown): Promise<RpcBody> {
  const res = await handleMcpJsonRpcRequest(payload);
  if (res.kind !== "response") throw new Error("expected a response");
  return res.body as RpcBody;
}

async function callTool(name: string, args?: Record<string, unknown>) {
  const body = await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  return body.result as {
    content: { type: string; text: string }[];
    structuredContent: Record<string, unknown>;
    isError: boolean;
  };
}

const SECRET_SITE = {
  id: "site_1",
  slug: "demo",
  name: "Demo",
  baseUrl: "https://demo.example.com",
  colorToken: "azul",
  active: true,
  publicIngestKey: "pk_live_SHOULD_NOT_LEAK",
  snapshotSecretEnc: "enc:SHOULD_NOT_LEAK",
  hasSnapshotSecret: true,
};

describe("protocolo MCP", () => {
  it("initialize devolve versão, capacidades e serverInfo", async () => {
    const body = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(body.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: MCP_CAPABILITIES,
      serverInfo: MCP_SERVER_INFO,
    });
    expect(typeof body.result?.instructions).toBe("string");
  });

  it("notificação sem id vira kind notification", async () => {
    const res = await handleMcpJsonRpcRequest({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(res).toEqual({ kind: "notification" });
  });

  it("ping devolve {}", async () => {
    const body = await rpc({ jsonrpc: "2.0", id: 2, method: "ping" });
    expect(body.result).toEqual({});
  });

  it("tools/list devolve as 5 ferramentas com annotations", async () => {
    const body = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const tools = body.result?.tools as {
      name: string;
      inputSchema: unknown;
      annotations: Record<string, unknown>;
    }[];
    expect(tools.map((t) => t.name).sort()).toEqual([
      "pulse_get_incidents",
      "pulse_get_overview",
      "pulse_get_site_details",
      "pulse_list_sites",
      "pulse_refresh_sites",
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema).toBeTruthy();
      expect(Object.keys(tool.annotations).sort()).toEqual([
        "destructiveHint",
        "idempotentHint",
        "openWorldHint",
        "readOnlyHint",
      ]);
    }
    const refresh = tools.find((t) => t.name === "pulse_refresh_sites");
    expect(refresh?.annotations.readOnlyHint).toBe(false);
  });

  it("método desconhecido devolve -32601", async () => {
    const body = await rpc({ jsonrpc: "2.0", id: 4, method: "nope/nope" });
    expect(body.error?.code).toBe(-32601);
  });

  it("ferramenta desconhecida devolve -32602", async () => {
    const body = await rpc({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "pulse_drop_everything" },
    });
    expect(body.error?.code).toBe(-32602);
  });
});

describe("tools/call", () => {
  beforeEach(() => {
    vi.mocked(listSitesForAdmin).mockReset();
    vi.mocked(getOverviewDashboardMetrics).mockReset();
    vi.mocked(getSiteDashboardMetrics).mockReset();
  });

  it("pulse_list_sites nunca expõe publicIngestKey nem snapshotSecretEnc", async () => {
    vi.mocked(listSitesForAdmin).mockResolvedValue([SECRET_SITE] as never);
    const result = await callTool("pulse_list_sites", {});
    const text = result.content[0].text;
    expect(result.isError).toBe(false);
    expect(text).not.toContain("publicIngestKey");
    expect(text).not.toContain("snapshotSecretEnc");
    expect(text).not.toContain("SHOULD_NOT_LEAK");
  });

  it("pulse_list_sites respeita activeOnly", async () => {
    vi.mocked(listSitesForAdmin).mockResolvedValue([
      SECRET_SITE,
      { ...SECRET_SITE, slug: "off", active: false },
    ] as never);
    const result = await callTool("pulse_list_sites", { activeOnly: true });
    const sites = result.structuredContent.sites as { slug: string }[];
    expect(sites.map((s) => s.slug)).toEqual(["demo"]);
  });

  it("pulse_get_overview devolve KPIs e corta topRoutes em 10", async () => {
    vi.mocked(getOverviewDashboardMetrics).mockResolvedValue({
      period: "30d",
      dbAvailable: true,
      kpis: { sitesTotal: 1 },
      sites: [{ slug: "demo", name: "Demo", status: "online", publicIngestKey: "x" }],
      topRoutes: Array.from({ length: 15 }, (_, i) => ({ route: `/r${i}` })),
      incidents: [],
    } as never);
    const result = await callTool("pulse_get_overview", { period: "30d" });
    const data = result.structuredContent as {
      kpis: unknown;
      sites: Record<string, unknown>[];
      topRoutes: unknown[];
    };
    expect(result.isError).toBe(false);
    expect(data.kpis).toEqual({ sitesTotal: 1 });
    expect(data.sites[0]).not.toHaveProperty("publicIngestKey");
    expect(data.topRoutes).toHaveLength(10);
  });

  it("pulse_get_overview com refresh sem banco pula a atualização", async () => {
    vi.mocked(getOverviewDashboardMetrics).mockResolvedValue({
      period: "30d",
      dbAvailable: false,
      kpis: {},
      sites: [],
      topRoutes: [],
      incidents: [],
    } as never);
    const result = await callTool("pulse_get_overview", { refresh: true });
    expect(result.structuredContent.refresh).toEqual({ skipped: "no_database" });
  });

  it("pulse_get_site_details omite usuários por padrão", async () => {
    vi.mocked(getSiteDashboardMetrics).mockResolvedValue(siteMetrics() as never);
    const result = await callTool("pulse_get_site_details", { slug: "demo" });
    const text = JSON.stringify(result.structuredContent);
    expect(text).not.toContain("Ana");
    expect(text).not.toContain("ana@example.com");
    const payload = (result.structuredContent.snapshot as { payload: { userList: { total: number; items?: unknown } } }).payload;
    expect(payload.userList.total).toBe(2);
    expect(payload.userList.items).toBeUndefined();
  });

  it("pulse_get_site_details com includeUsers limita e remove e-mail", async () => {
    vi.mocked(getSiteDashboardMetrics).mockResolvedValue(siteMetrics() as never);
    const result = await callTool("pulse_get_site_details", {
      slug: "demo",
      includeUsers: true,
      usersLimit: 1,
    });
    const text = JSON.stringify(result.structuredContent);
    expect(text).toContain("Ana");
    expect(text).not.toContain("Bruno");
    expect(text).not.toContain("ana@example.com");
    expect(text).not.toContain("passwordHash");
  });

  it("pulse_get_site_details de site inexistente vira isError", async () => {
    vi.mocked(getSiteDashboardMetrics).mockResolvedValue(null);
    const result = await callTool("pulse_get_site_details", { slug: "nope" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Site não encontrado");
  });

  it("pulse_get_incidents devolve incidentes consolidados", async () => {
    vi.mocked(getOverviewDashboardMetrics).mockResolvedValue({
      period: "7d",
      dbAvailable: true,
      incidents: [{ id: "i1", kind: "health", severity: "danger" }],
    } as never);
    const result = await callTool("pulse_get_incidents", { period: "7d" });
    expect(result.isError).toBe(false);
    expect(result.structuredContent.incidents).toHaveLength(1);
  });

  it("pulse_refresh_sites sem banco vira isError", async () => {
    const result = await callTool("pulse_refresh_sites", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Banco de dados indisponível");
  });

  it("argumentos inválidos vêm como isError com a causa", async () => {
    const result = await callTool("pulse_get_site_details", {
      slug: "Com Espaço",
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("slug");
  });

  it("usersLimit fora do intervalo é rejeitado", async () => {
    const result = await callTool("pulse_get_site_details", {
      slug: "demo",
      usersLimit: 500,
    });
    expect(result.isError).toBe(true);
  });

  it("erro interno não vaza a mensagem original", async () => {
    vi.mocked(listSitesForAdmin).mockRejectedValue(
      new Error("connection to db failed: password=hunter2"),
    );
    const result = await callTool("pulse_list_sites", {});
    expect(result.isError).toBe(true);
    expect(result.content[0].text).not.toContain("hunter2");
    expect(result.content[0].text).not.toContain("password");
  });
});

function siteMetrics() {
  return {
    period: "30d",
    dbAvailable: true,
    site: { slug: "demo", name: "Demo", publicIngestKey: "pk_SHOULD_NOT_LEAK" },
    snapshot: {
      fetchedAt: null,
      isStale: false,
      payload: {
        productName: "Demo",
        userList: {
          items: [
            { id: "u1", name: "Ana", email: "ana@example.com", createdAt: "2026-01-01", lastLoginAt: null },
            { id: "u2", name: "Bruno", email: "bruno@example.com", createdAt: "2026-01-02", lastLoginAt: null },
          ],
          limit: 1000,
          truncated: false,
          loadError: false,
        },
      },
    },
  };
}

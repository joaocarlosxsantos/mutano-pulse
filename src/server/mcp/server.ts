import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabaseUrl } from "@/db";
import { sites } from "@/db/schema";
import {
  getOverviewDashboardMetrics,
  getSiteDashboardMetrics,
  type PeriodKey,
} from "@/server/dashboard/metrics";
import { listSitesForAdmin } from "@/server/sites/service";
import { fetchAndCacheSiteSnapshot } from "@/server/sites/snapshot";
import { runSiteHealthCheck } from "@/server/sites/health-check";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_INFO = { name: "mutano-pulse-mcp", version: "1.0.0" };
export const MCP_CAPABILITIES = {
  tools: { listChanged: false },
  resources: { subscribe: false, listChanged: false },
  prompts: { listChanged: false },
};

const MCP_INSTRUCTIONS =
  "Ferramentas somente leitura (exceto pulse_refresh_sites) sobre os sites monitorados pelo Mutano Pulse. " +
  "Dados de usuários são pessoais: peça-os apenas quando necessário.";

const MAX_REFRESH_CONCURRENCY = 5;
const MAX_TOP_ROUTES = 10;
const DEFAULT_USERS_LIMIT = 25;

// Chaves que nunca podem sair em uma resposta MCP, em qualquer nível.
const SECRET_KEYS = new Set([
  "publicIngestKey",
  "snapshotSecretEnc",
  "passwordHash",
]);

export class McpToolError extends Error {}

const JSONRPC_ERRORS = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
} as const;

export type JsonRpcId = string | number | null;

export type McpDispatchResult =
  | { kind: "response"; status: 200; body: unknown }
  | { kind: "notification" };

function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (SECRET_KEYS.has(key)) continue;
      out[key] = stripSecrets(inner);
    }
    return out;
  }
  return value;
}

function jsonRpcSuccess(id: JsonRpcId, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
) {
  return {
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

const periodSchema = z.enum(["today", "7d", "30d", "90d"]);
const slugSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9-]+$/);

const overviewArgs = z.object({
  period: periodSchema.optional(),
  refresh: z.boolean().optional(),
});
const listSitesArgs = z.object({ activeOnly: z.boolean().optional() });
const siteDetailsArgs = z.object({
  slug: slugSchema,
  period: periodSchema.optional(),
  includeUsers: z.boolean().optional(),
  usersLimit: z.number().int().min(1).max(100).optional(),
  refresh: z.boolean().optional(),
});
const incidentsArgs = z.object({ period: periodSchema.optional() });
const refreshArgs = z.object({ slug: slugSchema.optional() });

type RefreshSite = {
  id: string;
  slug: string;
  name: string;
  healthUrl: string | null;
  healthExpectedStatus: number;
  snapshotUrl: string | null;
  snapshotSecretEnc: string | null;
};

type RefreshSummary = {
  slug: string;
  name: string;
  health: { ok: boolean; statusCode: number | null; latencyMs: number | null; errorCode: string | null } | null;
  snapshot: { ok: boolean; latencyMs: number | null; errorCode: string | null } | null;
};

async function refreshOne(site: RefreshSite): Promise<RefreshSummary> {
  const health = site.healthUrl ? await runSiteHealthCheck(site) : null;
  const snapshot = site.snapshotUrl ? await fetchAndCacheSiteSnapshot(site) : null;
  return {
    slug: site.slug,
    name: site.name,
    health: health
      ? {
          ok: health.ok,
          statusCode: health.statusCode ?? null,
          latencyMs: health.latencyMs ?? null,
          errorCode: health.errorCode ?? null,
        }
      : null,
    snapshot: snapshot
      ? {
          ok: snapshot.ok,
          latencyMs: snapshot.latencyMs ?? null,
          errorCode: snapshot.errorCode ?? null,
        }
      : null,
  };
}

async function loadActiveSites(slug?: string): Promise<RefreshSite[]> {
  const db = getDb();
  const where = slug
    ? and(eq(sites.slug, slug), eq(sites.active, true))
    : eq(sites.active, true);
  return db
    .select({
      id: sites.id,
      slug: sites.slug,
      name: sites.name,
      healthUrl: sites.healthUrl,
      healthExpectedStatus: sites.healthExpectedStatus,
      snapshotUrl: sites.snapshotUrl,
      snapshotSecretEnc: sites.snapshotSecretEnc,
    })
    .from(sites)
    .where(where);
}

async function refreshSites(slug?: string): Promise<RefreshSummary[]> {
  if (!hasDatabaseUrl()) {
    throw new McpToolError(
      "Banco de dados indisponível: não foi possível atualizar os sites.",
    );
  }
  const rows = await loadActiveSites(slug);
  if (slug && rows.length === 0) {
    throw new McpToolError(
      "Site não encontrado ou inativo. Use pulse_list_sites para ver os slugs.",
    );
  }
  return mapWithConcurrency(rows, MAX_REFRESH_CONCURRENCY, refreshOne);
}

type McpToolDefinition<A extends z.ZodType> = {
  name: string;
  description: string;
  argsSchema: A;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  run: (args: z.infer<A>) => Promise<unknown>;
};

function defineTool<A extends z.ZodType>(def: McpToolDefinition<A>) {
  return def;
}

const TOOLS = [
  defineTool({
    name: "pulse_get_overview",
    description:
      "Visão consolidada de todos os sites: KPIs, status, latência, uptime, visualizações, usuários, alertas e incidentes. Use refresh=true para atualizar health e snapshot antes.",
    argsSchema: overviewArgs,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    run: async (args) => {
      let refresh: RefreshSummary[] | { skipped: "no_database" } | undefined;
      if (args.refresh === true) {
        refresh = hasDatabaseUrl()
          ? await refreshSites()
          : { skipped: "no_database" };
      }
      const metrics = await getOverviewDashboardMetrics(
        args.period as PeriodKey | undefined,
      );
      return {
        period: metrics.period,
        dbAvailable: metrics.dbAvailable,
        kpis: metrics.kpis,
        sites: metrics.sites.map((site) => ({
          slug: site.slug,
          name: site.name,
          status: site.status,
          latencyMs: site.latencyMs,
          statusCode: site.statusCode,
          uptime24h: site.uptime24h,
          viewsInPeriod: site.viewsInPeriod,
          usersTotal: site.usersTotal,
          usersActive30d: site.usersActive30d,
          usersNew7d: site.usersNew7d,
          usersOnboardedPct: site.usersOnboardedPct,
          productKpis: site.productKpis,
          adoptionAlerts: site.adoptionAlerts,
          snapshotFetchedAt: site.snapshotFetchedAt,
          snapshotLastError: site.snapshotLastError,
        })),
        topRoutes: metrics.topRoutes.slice(0, MAX_TOP_ROUTES),
        incidents: metrics.incidents,
        ...(refresh !== undefined ? { refresh } : {}),
      };
    },
  }),
  defineTool({
    name: "pulse_list_sites",
    description:
      "Lista os sites cadastrados, sem chaves de ingestão nem segredos de snapshot.",
    argsSchema: listSitesArgs,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    run: async (args) => {
      const all = await listSitesForAdmin();
      const filtered =
        args.activeOnly === true ? all.filter((s) => s.active) : all;
      return { sites: filtered };
    },
  }),
  defineTool({
    name: "pulse_get_site_details",
    description:
      "Detalhes de um site: saúde, acessos, snapshot do produto. Usuários só entram com includeUsers=true, limitados por usersLimit; e-mails nunca são retornados.",
    argsSchema: siteDetailsArgs,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    run: async (args) => {
      let refresh: RefreshSummary[] | { skipped: "no_database" } | undefined;
      if (args.refresh === true) {
        refresh = hasDatabaseUrl()
          ? await refreshSites(args.slug)
          : { skipped: "no_database" };
      }
      const metrics = await getSiteDashboardMetrics(
        args.slug,
        args.period as PeriodKey | undefined,
      );
      if (!metrics) {
        throw new McpToolError(
          "Site não encontrado. Use pulse_list_sites para ver os slugs.",
        );
      }
      const includeUsers = args.includeUsers === true;
      const usersLimit = args.usersLimit ?? DEFAULT_USERS_LIMIT;
      const payload = metrics.snapshot.payload;
      let snapshotPayload: unknown = null;
      if (payload) {
        const { userList, ...rest } = payload;
        const userSummary = userList
          ? {
              total: userList.items.length,
              limit: userList.limit,
              truncated: userList.truncated,
              loadError: userList.loadError,
            }
          : null;
        const users =
          includeUsers && userList
            ? {
                ...userSummary,
                items: userList.items.slice(0, usersLimit).map((u) => {
                  const copy = { ...u };
                  delete copy.email;
                  return copy;
                }),
              }
            : userSummary;
        snapshotPayload = { ...rest, userList: users };
      }
      return {
        ...metrics,
        snapshot: { ...metrics.snapshot, payload: snapshotPayload },
        ...(refresh !== undefined ? { refresh } : {}),
      };
    },
  }),
  defineTool({
    name: "pulse_get_incidents",
    description:
      "Incidentes consolidados entre sites: HTTP, erros de snapshot e alertas de adoção (warn/danger).",
    argsSchema: incidentsArgs,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    run: async (args) => {
      const metrics = await getOverviewDashboardMetrics(
        args.period as PeriodKey | undefined,
      );
      return {
        period: metrics.period,
        dbAvailable: metrics.dbAvailable,
        incidents: metrics.incidents,
      };
    },
  }),
  defineTool({
    name: "pulse_refresh_sites",
    description:
      "Executa health check e snapshot de um site (slug) ou de todos os sites ativos. Retorna resumo sanitizado.",
    argsSchema: refreshArgs,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    run: async (args) => {
      return { results: await refreshSites(args.slug) };
    },
  }),
] as const;

type ToolDef = (typeof TOOLS)[number];

export function listMcpTools() {
  return TOOLS.map((tool) => {
    const schema = z.toJSONSchema(tool.argsSchema, { io: "input" }) as Record<
      string,
      unknown
    >;
    delete schema.$schema;
    return {
      name: tool.name,
      description: tool.description,
      inputSchema: schema,
      annotations: tool.annotations,
    };
  });
}

async function callTool(
  tool: ToolDef,
  rawArgs: unknown,
): Promise<{ content: { type: "text"; text: string }[]; structuredContent: unknown; isError: boolean }> {
  const parsed = tool.argsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return errorResult(
      `Argumentos inválidos para ${tool.name}: ${parsed.error.issues
        .map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`)
        .join("; ")}`,
    );
  }
  try {
    const result = stripSecrets(await tool.run(parsed.data as never));
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
      isError: false,
    };
  } catch (err) {
    if (err instanceof McpToolError) return errorResult(err.message);
    console.error(
      `[mcp] ${tool.name} failed:`,
      err instanceof Error ? err.name : "UnknownError",
    );
    return errorResult(
      `Falha ao executar ${tool.name}. Tente novamente em instantes.`,
    );
  }
}

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    structuredContent: { error: message },
    isError: true,
  };
}

export async function handleMcpJsonRpcRequest(
  payload: unknown,
): Promise<McpDispatchResult> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      kind: "response",
      status: 200,
      body: jsonRpcError(null, JSONRPC_ERRORS.invalidRequest, "Invalid Request"),
    };
  }

  const message = payload as {
    jsonrpc?: unknown;
    id?: unknown;
    method?: unknown;
    params?: unknown;
  };

  // Sem `id` é notificação: não há resposta JSON-RPC.
  if (!("id" in message)) {
    return { kind: "notification" };
  }

  const id: JsonRpcId =
    typeof message.id === "string" || typeof message.id === "number"
      ? message.id
      : null;

  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return {
      kind: "response",
      status: 200,
      body: jsonRpcError(id, JSONRPC_ERRORS.invalidRequest, "Invalid Request"),
    };
  }

  const params =
    message.params && typeof message.params === "object"
      ? (message.params as Record<string, unknown>)
      : {};

  switch (message.method) {
    case "initialize":
      return response(
        jsonRpcSuccess(id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: MCP_CAPABILITIES,
          serverInfo: MCP_SERVER_INFO,
          instructions: MCP_INSTRUCTIONS,
        }),
      );
    case "ping":
      return response(jsonRpcSuccess(id, {}));
    case "tools/list":
      return response(jsonRpcSuccess(id, { tools: listMcpTools() }));
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) {
        return response(
          jsonRpcError(id, JSONRPC_ERRORS.invalidParams, "Unknown tool", {
            name,
          }),
        );
      }
      return response(
        jsonRpcSuccess(id, await callTool(tool, params.arguments)),
      );
    }
    default:
      return response(
        jsonRpcError(id, JSONRPC_ERRORS.methodNotFound, "Method not found"),
      );
  }
}

function response(body: unknown): McpDispatchResult {
  return { kind: "response", status: 200, body };
}

export function getMcpServerMetadata() {
  return {
    name: MCP_SERVER_INFO.name,
    version: MCP_SERVER_INFO.version,
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http",
    endpoint: "/api/mcp",
    auth: "Bearer",
    tools: TOOLS.map((t) => t.name),
  };
}

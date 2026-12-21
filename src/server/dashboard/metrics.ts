import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { getDb, hasDatabaseUrl } from "@/db";
import {
  type SiteCapabilities,
  siteAccessDaily,
  siteHealthChecks,
  siteSnapshotCache,
  sites,
} from "@/db/schema";
import {
  type PulseProductSnapshotV1,
  pulseProductSnapshotV1Schema,
} from "@/lib/pulse-snapshot";
import { SITE_COLOR_TOKENS, type SiteColorToken } from "@/lib/site-snippets";
import { SNAPSHOT_CACHE_TTL_MS } from "@/server/sites/snapshot";

export type PeriodKey = "today" | "7d" | "30d" | "90d";

export type SiteHealthStatus =
  | "online"
  | "degraded"
  | "offline"
  | "unconfigured";

export interface DailyAccessPoint {
  day: string;
  views: number;
}

export interface UserGrowthPoint {
  day: string;
  newUsers: number;
  totalUsers: number;
}

export interface ComparativeDailyPoint {
  day: string;
  total: number;
  bySite: Record<string, number>;
}

export interface RouteAccessPoint {
  route: string;
  views: number;
}

export interface CrossSiteRoutePoint {
  siteId: string;
  siteSlug: string;
  siteName: string;
  colorToken: SiteColorToken;
  route: string;
  views: number;
}

export interface HeaderSiteItem {
  id: string;
  slug: string;
  name: string;
  colorToken: SiteColorToken;
  status: SiteHealthStatus;
}

export type ProductKpiFormat = "number" | "percent" | "ms" | "bytes";
export type AdoptionTone = "default" | "ok" | "warn" | "danger";

export interface ProductKpi {
  key: string;
  label: string;
  value: number;
  format: ProductKpiFormat;
  hint: string | null;
}

export interface AdoptionItem {
  key: string;
  label: string;
  value: number;
  tone: AdoptionTone;
}

export interface OverviewSiteSummary {
  id: string;
  slug: string;
  name: string;
  baseUrl: string;
  colorToken: SiteColorToken;
  capabilities: SiteCapabilities;
  status: SiteHealthStatus;
  latencyMs: number | null;
  statusCode: number | null;
  uptime24h: number | null;
  viewsInPeriod: number;
  usersTotal: number | null;
  usersActive30d: number | null;
  usersNew7d: number | null;
  usersOnboardedPct: number | null;
  productKpis: ProductKpi[];
  adoptionAlerts: AdoptionItem[];
  adoptionHighlights: AdoptionItem[];
  snapshotFetchedAt: string | null;
  snapshotLastError: string | null;
}

export interface DashboardIncident {
  id: string;
  siteSlug: string;
  siteName: string;
  kind: "health" | "adoption" | "snapshot";
  severity: "danger" | "warn";
  title: string;
  detail: string;
  occurredAt: string;
}

export interface OverviewDashboardMetrics {
  period: PeriodKey;
  dbAvailable: boolean;
  headerSites: HeaderSiteItem[];
  kpis: {
    sitesTotal: number;
    sitesOnline: number;
    sitesWithAlert: number;
    viewsInPeriod: number;
    viewsPreviousPeriod: number;
    viewsVariationPct: number | null;
    usersTotal: number;
    usersActive30d: number;
    usersSiteCount: number;
    avgUptime24h: number | null;
    avgLatencyMs: number | null;
  };
  sites: OverviewSiteSummary[];
  comparativeSeries: ComparativeDailyPoint[];
  topRoutes: CrossSiteRoutePoint[];
  incidents: DashboardIncident[];
}

export interface SitePingPoint {
  checkedAt: string;
  label: string;
  latencyMs: number;
  ok: boolean;
  statusCode: number | null;
}

export interface SiteHealthIncident {
  id: string;
  checkedAt: string;
  statusCode: number | null;
  latencyMs: number;
  errorCode: string | null;
}

export interface SiteDashboardMetrics {
  period: PeriodKey;
  dbAvailable: boolean;
  headerSites: HeaderSiteItem[];
  site: {
    id: string;
    slug: string;
    name: string;
    baseUrl: string;
    colorToken: SiteColorToken;
    active: boolean;
    capabilities: SiteCapabilities;
    healthUrl: string | null;
    snapshotUrl: string | null;
  };
  health: {
    status: SiteHealthStatus;
    currentLatencyMs: number | null;
    currentStatusCode: number | null;
    lastCheckedAt: string | null;
    uptime24h: number | null;
    uptime7d: number | null;
    uptime30d: number | null;
    recentPings: SitePingPoint[];
    recentIncidents: SiteHealthIncident[];
  };
  access: {
    today: number;
    last7d: number;
    last30d: number;
    periodTotal: number;
    previousPeriodTotal: number;
    variationPct: number | null;
    dailyViews: DailyAccessPoint[];
    topRoutes: RouteAccessPoint[];
  };
  snapshot: {
    fetchedAt: string | null;
    isStale: boolean;
    latencyMs: number | null;
    lastError: string | null;
    lastErrorAt: string | null;
    payload: PulseProductSnapshotV1 | null;
  };
}

export const MAX_GROWTH_TIMELINE_DAYS = 365;

const DAY_MS = 86_400_000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePeriodParam(
  raw?: string | string[] | null,
): PeriodKey {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (
    value === "today" ||
    value === "7d" ||
    value === "30d" ||
    value === "90d"
  ) {
    return value;
  }
  return "30d";
}

export function periodToDays(period: PeriodKey): number {
  switch (period) {
    case "today":
      return 1;
    case "7d":
      return 7;
    case "30d":
      return 30;
    case "90d":
      return 90;
  }
}

export function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildLastNDaysKeys(
  days: number,
  now: Date = new Date(),
): string[] {
  const count = Math.max(1, Math.floor(days));
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    keys.push(toUtcDateKey(new Date(todayUtc.getTime() - i * DAY_MS)));
  }
  return keys;
}

export function fillDailyViews(
  rows: Array<{ day: string; views: number }>,
  days: number = 30,
  now: Date = new Date(),
): DailyAccessPoint[] {
  const keys = buildLastNDaysKeys(days, now);
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = row.day.slice(0, 10);
    map.set(key, (map.get(key) ?? 0) + Number(row.views || 0));
  }
  return keys.map((day) => ({
    day,
    views: map.get(day) ?? 0,
  }));
}

export function buildComparativeDailySeries(
  siteList: Array<{ slug: string; id: string }>,
  rows: Array<{ siteId: string; day: string; views: number }>,
  days: number = 30,
  now: Date = new Date(),
): ComparativeDailyPoint[] {
  const keys = buildLastNDaysKeys(days, now);
  const slugById = new Map<string, string>();
  for (const s of siteList) {
    slugById.set(s.id, s.slug);
  }

  const dayMap = new Map<string, Record<string, number>>();
  for (const key of keys) {
    const initial: Record<string, number> = {};
    for (const s of siteList) {
      initial[s.slug] = 0;
    }
    dayMap.set(key, initial);
  }

  for (const row of rows) {
    const slug = slugById.get(row.siteId);
    if (!slug) continue;
    const key = row.day.slice(0, 10);
    const bucket = dayMap.get(key);
    if (!bucket) continue;
    bucket[slug] = (bucket[slug] ?? 0) + Number(row.views || 0);
  }

  return keys.map((day) => {
    const bySite = dayMap.get(day) ?? {};
    let total = 0;
    for (const val of Object.values(bySite)) {
      total += val;
    }
    return {
      day,
      total,
      bySite,
    };
  });
}

export function computeUptimePct(
  checks: Array<{ ok: boolean }>,
): number | null {
  if (checks.length === 0) return null;
  let okCount = 0;
  for (const c of checks) {
    if (c.ok) okCount++;
  }
  return Math.round((okCount / checks.length) * 1000) / 10;
}

export function computeSiteStatus(input: {
  healthEnabled: boolean;
  healthUrl: string | null;
  latestCheck: { ok: boolean } | null;
  uptime24h: number | null;
}): SiteHealthStatus {
  if (!input.healthEnabled || !input.healthUrl || !input.latestCheck) {
    return "unconfigured";
  }
  if (!input.latestCheck.ok) {
    return "offline";
  }
  if (input.uptime24h !== null && input.uptime24h < 99) {
    return "degraded";
  }
  return "online";
}

export function computeVariationPct(
  current: number,
  previous: number,
): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function buildCumulativeUserGrowth(
  rows: Array<{ day: string; newUsers: number }>,
  now: Date = new Date(),
): UserGrowthPoint[] {
  const dailyMap = new Map<string, number>();
  let minDayKey: string | null = null;

  for (const row of rows) {
    const key = row.day.slice(0, 10);
    if (!DATE_KEY_RE.test(key)) continue;
    const count = Math.max(0, Math.floor(Number(row.newUsers) || 0));
    dailyMap.set(key, (dailyMap.get(key) ?? 0) + count);
    if (!minDayKey || key < minDayKey) {
      minDayKey = key;
    }
  }

  if (!minDayKey) {
    return [];
  }

  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const todayKey = toUtcDateKey(todayUtc);
  const startKey = minDayKey <= todayKey ? minDayKey : todayKey;

  const [sy, sm, sd] = startKey.split("-").map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd));

  const totalDays =
    Math.floor((todayUtc.getTime() - startUtc.getTime()) / DAY_MS) + 1;

  let cumulative = 0;
  const fullSeries: UserGrowthPoint[] = [];

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startUtc.getTime() + i * DAY_MS);
    const key = toUtcDateKey(d);
    const newUsers = dailyMap.get(key) ?? 0;
    cumulative += newUsers;
    fullSeries.push({
      day: key,
      newUsers,
      totalUsers: cumulative,
    });
  }

  if (fullSeries.length <= MAX_GROWTH_TIMELINE_DAYS) {
    return fullSeries;
  }

  return fullSeries.slice(fullSeries.length - MAX_GROWTH_TIMELINE_DAYS);
}

function normalizeColorToken(raw: string): SiteColorToken {
  return (SITE_COLOR_TOKENS as readonly string[]).includes(raw)
    ? (raw as SiteColorToken)
    : "accent";
}

function parseSnapshotPayload(raw: unknown): PulseProductSnapshotV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = pulseProductSnapshotV1Schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const PRODUCT_KPI_LIMIT = 3;
const ADOPTION_HIGHLIGHT_LIMIT = 4;
const ADOPTION_TONE_RANK: Record<AdoptionTone, number> = {
  danger: 0,
  warn: 1,
  ok: 2,
  default: 3,
};

export function extractProductKpis(
  payload: PulseProductSnapshotV1 | null,
): ProductKpi[] {
  return (payload?.kpis ?? []).slice(0, PRODUCT_KPI_LIMIT).map((kpi) => ({
    key: kpi.key,
    label: kpi.label,
    value: kpi.value,
    format: kpi.format ?? "number",
    hint: kpi.hint ?? null,
  }));
}

export function extractAdoptionAlerts(
  payload: PulseProductSnapshotV1 | null,
): AdoptionItem[] {
  return (payload?.adoption ?? [])
    .filter((item) => item.tone === "danger" || item.tone === "warn")
    .map(toAdoptionItem);
}

export function extractAdoptionHighlights(
  payload: PulseProductSnapshotV1 | null,
): AdoptionItem[] {
  return [...(payload?.adoption ?? [])]
    .sort(
      (a, b) =>
        ADOPTION_TONE_RANK[a.tone ?? "default"] -
        ADOPTION_TONE_RANK[b.tone ?? "default"],
    )
    .slice(0, ADOPTION_HIGHLIGHT_LIMIT)
    .map(toAdoptionItem);
}

function toAdoptionItem(item: {
  key: string;
  label: string;
  value: number;
  tone?: AdoptionTone;
}): AdoptionItem {
  return {
    key: item.key,
    label: item.label,
    value: item.value,
    tone: item.tone ?? "default",
  };
}

function sanitizeErrorCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return raw.slice(0, 64);
}

function formatShortTimeLabel(date: Date): string {
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function emptyOverviewMetrics(
  period: PeriodKey,
  dbAvailable: boolean,
): OverviewDashboardMetrics {
  return {
    period,
    dbAvailable,
    headerSites: [],
    kpis: {
      sitesTotal: 0,
      sitesOnline: 0,
      sitesWithAlert: 0,
      viewsInPeriod: 0,
      viewsPreviousPeriod: 0,
      viewsVariationPct: null,
      usersTotal: 0,
      usersActive30d: 0,
      usersSiteCount: 0,
      avgUptime24h: null,
      avgLatencyMs: null,
    },
    sites: [],
    comparativeSeries: buildComparativeDailySeries([], [], periodToDays(period)),
    topRoutes: [],
    incidents: [],
  };
}

export async function getOverviewDashboardMetrics(
  period: PeriodKey = "30d",
  now: Date = new Date(),
): Promise<OverviewDashboardMetrics> {
  if (!hasDatabaseUrl()) {
    return emptyOverviewMetrics(period, false);
  }

  try {
    const db = getDb();
    const days = periodToDays(period);
    const currentStartKey = buildLastNDaysKeys(days, now)[0];
    const prevStartDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
        (days * 2 - 1) * DAY_MS,
    );
    const prevStartKey = toUtcDateKey(prevStartDate);
    const since24h = new Date(now.getTime() - 24 * 60 * 60_000);
    const since7d = new Date(now.getTime() - 7 * DAY_MS);

    const [
      activeSites,
      healthRows24h,
      latestHealthRows,
      accessRowsPeriod,
      accessRowsPrevPeriod,
      topRouteRows,
      snapshotRows,
      recentHealthFailures,
    ] = await Promise.all([
      db
        .select()
        .from(sites)
        .where(eq(sites.active, true))
        .orderBy(sites.sortOrder, sites.createdAt),
      db
        .select({
          siteId: siteHealthChecks.siteId,
          ok: siteHealthChecks.ok,
          latencyMs: siteHealthChecks.latencyMs,
        })
        .from(siteHealthChecks)
        .where(gte(siteHealthChecks.checkedAt, since24h)),
      db
        .selectDistinctOn([siteHealthChecks.siteId], {
          siteId: siteHealthChecks.siteId,
          ok: siteHealthChecks.ok,
          statusCode: siteHealthChecks.statusCode,
          latencyMs: siteHealthChecks.latencyMs,
          checkedAt: siteHealthChecks.checkedAt,
        })
        .from(siteHealthChecks)
        .orderBy(siteHealthChecks.siteId, desc(siteHealthChecks.checkedAt)),
      db
        .select({
          siteId: siteAccessDaily.siteId,
          day: siteAccessDaily.day,
          views: sql<number>`sum(${siteAccessDaily.views})::int`,
        })
        .from(siteAccessDaily)
        .where(gte(siteAccessDaily.day, currentStartKey))
        .groupBy(siteAccessDaily.siteId, siteAccessDaily.day),
      db
        .select({
          siteId: siteAccessDaily.siteId,
          views: sql<number>`sum(${siteAccessDaily.views})::int`,
        })
        .from(siteAccessDaily)
        .where(
          and(
            gte(siteAccessDaily.day, prevStartKey),
            lt(siteAccessDaily.day, currentStartKey),
          ),
        )
        .groupBy(siteAccessDaily.siteId),
      db
        .select({
          siteId: siteAccessDaily.siteId,
          route: siteAccessDaily.route,
          views: sql<number>`sum(${siteAccessDaily.views})::int`,
        })
        .from(siteAccessDaily)
        .where(gte(siteAccessDaily.day, currentStartKey))
        .groupBy(siteAccessDaily.siteId, siteAccessDaily.route)
        .orderBy(desc(sql`sum(${siteAccessDaily.views})`))
        .limit(10),
      db.select().from(siteSnapshotCache),
      db
        .select({
          id: siteHealthChecks.id,
          siteId: siteHealthChecks.siteId,
          checkedAt: siteHealthChecks.checkedAt,
          statusCode: siteHealthChecks.statusCode,
          latencyMs: siteHealthChecks.latencyMs,
          errorCode: siteHealthChecks.errorCode,
        })
        .from(siteHealthChecks)
        .where(
          and(
            eq(siteHealthChecks.ok, false),
            gte(siteHealthChecks.checkedAt, since7d),
          ),
        )
        .orderBy(desc(siteHealthChecks.checkedAt))
        .limit(20),
    ]);

    const siteById = new Map(activeSites.map((s) => [s.id, s]));

    const checks24hBySite = new Map<
      string,
      Array<{ ok: boolean; latencyMs: number }>
    >();
    for (const row of healthRows24h) {
      const list = checks24hBySite.get(row.siteId) ?? [];
      list.push({ ok: row.ok, latencyMs: row.latencyMs });
      checks24hBySite.set(row.siteId, list);
    }

    const latestBySite = new Map(latestHealthRows.map((r) => [r.siteId, r]));
    const snapshotBySite = new Map(snapshotRows.map((r) => [r.siteId, r]));

    const viewsBySite = new Map<string, number>();
    for (const row of accessRowsPeriod) {
      viewsBySite.set(
        row.siteId,
        (viewsBySite.get(row.siteId) ?? 0) + Number(row.views || 0),
      );
    }

    let viewsPreviousPeriod = 0;
    for (const row of accessRowsPrevPeriod) {
      if (siteById.has(row.siteId)) {
        viewsPreviousPeriod += Number(row.views || 0);
      }
    }

    const headerSites: HeaderSiteItem[] = [];
    const siteSummaries: OverviewSiteSummary[] = [];
    const incidents: DashboardIncident[] = [];

    let sitesOnline = 0;
    let sitesWithAlert = 0;
    let viewsInPeriod = 0;
    let usersTotal = 0;
    let usersActive30d = 0;
    let usersSiteCount = 0;
    const uptimes: number[] = [];
    const latencies: number[] = [];

    for (const s of activeSites) {
      const colorToken = normalizeColorToken(s.colorToken);
      const latest = latestBySite.get(s.id) ?? null;
      const checks24h = checks24hBySite.get(s.id) ?? [];
      const uptime24h = computeUptimePct(checks24h);
      const status = computeSiteStatus({
        healthEnabled: Boolean(s.capabilities?.health),
        healthUrl: s.healthUrl,
        latestCheck: latest ? { ok: latest.ok } : null,
        uptime24h,
      });

      if (status === "online") sitesOnline++;
      if (status === "offline" || status === "degraded") sitesWithAlert++;
      if (uptime24h !== null) uptimes.push(uptime24h);
      if (latest) latencies.push(latest.latencyMs);

      const siteViews = viewsBySite.get(s.id) ?? 0;
      viewsInPeriod += siteViews;

      const snapRow = snapshotBySite.get(s.id);
      const parsedPayload = parseSnapshotPayload(snapRow?.payload);
      const siteUsersTotal =
        s.capabilities?.users && parsedPayload?.users
          ? parsedPayload.users.total
          : null;
      const siteUsersActive30d =
        s.capabilities?.users && parsedPayload?.users
          ? (parsedPayload.users.active30d ?? null)
          : null;
      const siteUsersNew7d =
        s.capabilities?.users && parsedPayload?.users
          ? parsedPayload.users.last7d
          : null;
      const siteUsersOnboardedPct =
        s.capabilities?.users && parsedPayload?.users
          ? (parsedPayload.users.onboardedPct ?? null)
          : null;

      if (s.capabilities?.users && parsedPayload?.users) {
        usersSiteCount++;
        usersTotal += parsedPayload.users.total;
        usersActive30d += parsedPayload.users.active30d ?? 0;
      }

      if (snapRow?.lastError) {
        incidents.push({
          id: `snap_${s.id}`,
          siteSlug: s.slug,
          siteName: s.name,
          kind: "snapshot",
          severity: "warn",
          title: "Falha ao atualizar snapshot",
          detail: sanitizeErrorCode(snapRow.lastError) ?? "snapshot_error",
          occurredAt: (snapRow.lastErrorAt ?? now).toISOString(),
        });
      }

      if (parsedPayload?.adoption) {
        for (const item of parsedPayload.adoption) {
          if (item.tone === "danger" || item.tone === "warn") {
            incidents.push({
              id: `adopt_${s.id}_${item.key}`,
              siteSlug: s.slug,
              siteName: s.name,
              kind: "adoption",
              severity: item.tone,
              title: item.label,
              detail: `Valor atual: ${item.value}`,
              occurredAt: parsedPayload.generatedAt,
            });
          }
        }
      }

      headerSites.push({
        id: s.id,
        slug: s.slug,
        name: s.name,
        colorToken,
        status,
      });

      siteSummaries.push({
        id: s.id,
        slug: s.slug,
        name: s.name,
        baseUrl: s.baseUrl,
        colorToken,
        capabilities: s.capabilities,
        status,
        latencyMs: latest?.latencyMs ?? null,
        statusCode: latest?.statusCode ?? null,
        uptime24h,
        viewsInPeriod: siteViews,
        usersTotal: siteUsersTotal,
        usersActive30d: siteUsersActive30d,
        usersNew7d: siteUsersNew7d,
        usersOnboardedPct: siteUsersOnboardedPct,
        productKpis: extractProductKpis(parsedPayload),
        adoptionAlerts: extractAdoptionAlerts(parsedPayload),
        adoptionHighlights: extractAdoptionHighlights(parsedPayload),
        snapshotFetchedAt: snapRow?.fetchedAt
          ? snapRow.fetchedAt.toISOString()
          : null,
        snapshotLastError: sanitizeErrorCode(snapRow?.lastError),
      });
    }

    for (const fail of recentHealthFailures) {
      const site = siteById.get(fail.siteId);
      if (!site) continue;
      incidents.push({
        id: `health_${fail.id}`,
        siteSlug: site.slug,
        siteName: site.name,
        kind: "health",
        severity: "danger",
        title: "Falha no health check",
        detail: `${fail.errorCode ?? "bad_status"}${fail.statusCode ? ` (HTTP ${fail.statusCode})` : ""} · ${fail.latencyMs} ms`,
        occurredAt: fail.checkedAt.toISOString(),
      });
    }

    incidents.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

    const comparativeSeries = buildComparativeDailySeries(
      activeSites.map((s) => ({ id: s.id, slug: s.slug })),
      accessRowsPeriod,
      days,
      now,
    );

    const topRoutes: CrossSiteRoutePoint[] = [];
    for (const row of topRouteRows) {
      const site = siteById.get(row.siteId);
      if (!site) continue;
      topRoutes.push({
        siteId: site.id,
        siteSlug: site.slug,
        siteName: site.name,
        colorToken: normalizeColorToken(site.colorToken),
        route: row.route,
        views: Number(row.views || 0),
      });
    }

    const avgUptime24h =
      uptimes.length > 0
        ? Math.round(
            (uptimes.reduce((acc, v) => acc + v, 0) / uptimes.length) * 10,
          ) / 10
        : null;

    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(
            latencies.reduce((acc, v) => acc + v, 0) / latencies.length,
          )
        : null;

    return {
      period,
      dbAvailable: true,
      headerSites,
      kpis: {
        sitesTotal: activeSites.length,
        sitesOnline,
        sitesWithAlert,
        viewsInPeriod,
        viewsPreviousPeriod,
        viewsVariationPct: computeVariationPct(
          viewsInPeriod,
          viewsPreviousPeriod,
        ),
        usersTotal,
        usersActive30d,
        usersSiteCount,
        avgUptime24h,
        avgLatencyMs,
      },
      sites: siteSummaries,
      comparativeSeries,
      topRoutes,
      incidents: incidents.slice(0, 15),
    };
  } catch (err) {
    console.error(
      "[dashboard-metrics] overview failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return emptyOverviewMetrics(period, false);
  }
}

export async function getSiteDashboardMetrics(
  slug: string,
  period: PeriodKey = "30d",
  now: Date = new Date(),
): Promise<SiteDashboardMetrics | null> {
  if (!hasDatabaseUrl()) {
    return null;
  }

  try {
    const db = getDb();
    const days = periodToDays(period);
    const todayKey = toUtcDateKey(now);
    const start7dKey = buildLastNDaysKeys(7, now)[0];
    const start30dKey = buildLastNDaysKeys(30, now)[0];
    const periodStartKey = buildLastNDaysKeys(days, now)[0];
    const prevStartDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
        (days * 2 - 1) * DAY_MS,
    );
    const prevStartKey = toUtcDateKey(prevStartDate);
    const minAccessKey =
      periodStartKey < start30dKey ? periodStartKey : start30dKey;

    const since24h = new Date(now.getTime() - 24 * 60 * 60_000);
    const since7d = new Date(now.getTime() - 7 * DAY_MS);
    const since30d = new Date(now.getTime() - 30 * DAY_MS);

    const [allActiveSites, targetRows] = await Promise.all([
      db
        .select()
        .from(sites)
        .where(eq(sites.active, true))
        .orderBy(sites.sortOrder, sites.createdAt),
      db.select().from(sites).where(eq(sites.slug, slug)).limit(1),
    ]);

    const target = targetRows[0];
    if (!target) {
      return null;
    }

    const [
      latestAllHealth,
      health30dRows,
      recentPingRows,
      recentIncidentRows,
      accessDailyRows,
      prevAccessRows,
      topRouteRows,
      snapshotRows,
    ] = await Promise.all([
      db
        .selectDistinctOn([siteHealthChecks.siteId], {
          siteId: siteHealthChecks.siteId,
          ok: siteHealthChecks.ok,
          checkedAt: siteHealthChecks.checkedAt,
        })
        .from(siteHealthChecks)
        .orderBy(siteHealthChecks.siteId, desc(siteHealthChecks.checkedAt)),
      db
        .select({
          ok: siteHealthChecks.ok,
          checkedAt: siteHealthChecks.checkedAt,
        })
        .from(siteHealthChecks)
        .where(
          and(
            eq(siteHealthChecks.siteId, target.id),
            gte(siteHealthChecks.checkedAt, since30d),
          ),
        ),
      db
        .select({
          checkedAt: siteHealthChecks.checkedAt,
          latencyMs: siteHealthChecks.latencyMs,
          ok: siteHealthChecks.ok,
          statusCode: siteHealthChecks.statusCode,
        })
        .from(siteHealthChecks)
        .where(eq(siteHealthChecks.siteId, target.id))
        .orderBy(desc(siteHealthChecks.checkedAt))
        .limit(30),
      db
        .select({
          id: siteHealthChecks.id,
          checkedAt: siteHealthChecks.checkedAt,
          statusCode: siteHealthChecks.statusCode,
          latencyMs: siteHealthChecks.latencyMs,
          errorCode: siteHealthChecks.errorCode,
        })
        .from(siteHealthChecks)
        .where(
          and(
            eq(siteHealthChecks.siteId, target.id),
            eq(siteHealthChecks.ok, false),
          ),
        )
        .orderBy(desc(siteHealthChecks.checkedAt))
        .limit(10),
      db
        .select({
          day: siteAccessDaily.day,
          views: sql<number>`sum(${siteAccessDaily.views})::int`,
        })
        .from(siteAccessDaily)
        .where(
          and(
            eq(siteAccessDaily.siteId, target.id),
            gte(siteAccessDaily.day, minAccessKey),
          ),
        )
        .groupBy(siteAccessDaily.day),
      db
        .select({
          views: sql<number>`coalesce(sum(${siteAccessDaily.views}), 0)::int`,
        })
        .from(siteAccessDaily)
        .where(
          and(
            eq(siteAccessDaily.siteId, target.id),
            gte(siteAccessDaily.day, prevStartKey),
            lt(siteAccessDaily.day, periodStartKey),
          ),
        ),
      db
        .select({
          route: siteAccessDaily.route,
          views: sql<number>`sum(${siteAccessDaily.views})::int`,
        })
        .from(siteAccessDaily)
        .where(
          and(
            eq(siteAccessDaily.siteId, target.id),
            gte(siteAccessDaily.day, periodStartKey),
          ),
        )
        .groupBy(siteAccessDaily.route)
        .orderBy(desc(sql`sum(${siteAccessDaily.views})`))
        .limit(10),
      db
        .select()
        .from(siteSnapshotCache)
        .where(eq(siteSnapshotCache.siteId, target.id))
        .limit(1),
    ]);

    const latestBySite = new Map(latestAllHealth.map((r) => [r.siteId, r]));
    const headerSites: HeaderSiteItem[] = allActiveSites.map((s) => {
      const latest = latestBySite.get(s.id) ?? null;
      return {
        id: s.id,
        slug: s.slug,
        name: s.name,
        colorToken: normalizeColorToken(s.colorToken),
        status: computeSiteStatus({
          healthEnabled: Boolean(s.capabilities?.health),
          healthUrl: s.healthUrl,
          latestCheck: latest ? { ok: latest.ok } : null,
          uptime24h: null,
        }),
      };
    });

    const checks24h = health30dRows.filter((r) => r.checkedAt >= since24h);
    const checks7d = health30dRows.filter((r) => r.checkedAt >= since7d);
    const uptime24h = computeUptimePct(checks24h);
    const uptime7d = computeUptimePct(checks7d);
    const uptime30d = computeUptimePct(health30dRows);

    const latestPing = recentPingRows[0] ?? null;
    const siteStatus = computeSiteStatus({
      healthEnabled: Boolean(target.capabilities?.health),
      healthUrl: target.healthUrl,
      latestCheck: latestPing ? { ok: latestPing.ok } : null,
      uptime24h,
    });

    const recentPings: SitePingPoint[] = [...recentPingRows]
      .reverse()
      .map((p) => ({
        checkedAt: p.checkedAt.toISOString(),
        label: formatShortTimeLabel(p.checkedAt),
        latencyMs: p.latencyMs,
        ok: p.ok,
        statusCode: p.statusCode ?? null,
      }));

    const recentIncidents: SiteHealthIncident[] = recentIncidentRows.map(
      (inc) => ({
        id: inc.id,
        checkedAt: inc.checkedAt.toISOString(),
        statusCode: inc.statusCode ?? null,
        latencyMs: inc.latencyMs,
        errorCode: sanitizeErrorCode(inc.errorCode),
      }),
    );

    let todayViews = 0;
    let last7dViews = 0;
    let last30dViews = 0;
    let periodTotal = 0;
    const periodRows: Array<{ day: string; views: number }> = [];

    for (const row of accessDailyRows) {
      const dayKey = row.day.slice(0, 10);
      const count = Number(row.views || 0);
      if (dayKey === todayKey) todayViews += count;
      if (dayKey >= start7dKey) last7dViews += count;
      if (dayKey >= start30dKey) last30dViews += count;
      if (dayKey >= periodStartKey) {
        periodTotal += count;
        periodRows.push({ day: dayKey, views: count });
      }
    }

    const previousPeriodTotal = Number(prevAccessRows[0]?.views ?? 0);
    const dailyViews = fillDailyViews(periodRows, days, now);
    const topRoutes: RouteAccessPoint[] = topRouteRows.map((r) => ({
      route: r.route,
      views: Number(r.views || 0),
    }));

    const snapRow = snapshotRows[0] ?? null;
    const fetchedAtMs = snapRow?.fetchedAt ? snapRow.fetchedAt.getTime() : null;
    const isStale =
      fetchedAtMs === null || now.getTime() - fetchedAtMs > SNAPSHOT_CACHE_TTL_MS;

    return {
      period,
      dbAvailable: true,
      headerSites,
      site: {
        id: target.id,
        slug: target.slug,
        name: target.name,
        baseUrl: target.baseUrl,
        colorToken: normalizeColorToken(target.colorToken),
        active: target.active,
        capabilities: target.capabilities,
        healthUrl: target.healthUrl ?? null,
        snapshotUrl: target.snapshotUrl ?? null,
      },
      health: {
        status: siteStatus,
        currentLatencyMs: latestPing?.latencyMs ?? null,
        currentStatusCode: latestPing?.statusCode ?? null,
        lastCheckedAt: latestPing ? latestPing.checkedAt.toISOString() : null,
        uptime24h,
        uptime7d,
        uptime30d,
        recentPings,
        recentIncidents,
      },
      access: {
        today: todayViews,
        last7d: last7dViews,
        last30d: last30dViews,
        periodTotal,
        previousPeriodTotal,
        variationPct: computeVariationPct(periodTotal, previousPeriodTotal),
        dailyViews,
        topRoutes,
      },
      snapshot: {
        fetchedAt: snapRow?.fetchedAt ? snapRow.fetchedAt.toISOString() : null,
        isStale,
        latencyMs: snapRow?.latencyMs ?? null,
        lastError: sanitizeErrorCode(snapRow?.lastError),
        lastErrorAt: snapRow?.lastErrorAt
          ? snapRow.lastErrorAt.toISOString()
          : null,
        payload: parseSnapshotPayload(snapRow?.payload),
      },
    };
  } catch (err) {
    console.error(
      "[dashboard-metrics] site failed:",
      err instanceof Error ? err.name : "UnknownError",
    );
    return null;
  }
}

import { AlertTriangle, ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { AutoSnapshotRefresh } from "@/components/pulse/auto-snapshot-refresh";
import { SITE_STATUS_META } from "@/components/pulse/color-tokens";
import { PulseHeader } from "@/components/pulse/pulse-header";
import {
  ProductBreakdownChart,
  ProductSeriesChart,
  SiteDailyAccessChart,
  SiteLatencyChart,
  UserGrowthTimeline,
  UsersAndActivityChart,
  UserSegmentsChart,
} from "@/components/pulse/site-charts";
import { UsersTable } from "@/components/pulse/users-table";
import { Card, CardHeader, Section } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { requireAdminSession } from "@/server/admin/auth";
import {
  getSiteDashboardMetrics,
  parsePeriodParam,
} from "@/server/dashboard/metrics";

export const dynamic = "force-dynamic";

function formatRelativeMinutes(iso: string | null): string {
  if (!iso) return "Nunca atualizado";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Data desconhecida";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "Atualizado agora";
  if (diffMin === 1) return "Atualizado há 1 min";
  if (diffMin < 60) return `Atualizado há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH === 1) return "Atualizado há 1 h";
  if (diffH < 24) return `Atualizado há ${diffH} h`;
  return `Atualizado em ${new Date(ts).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  })}`;
}

function formatDateTimePtBr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function formatKpiValue(
  value: number,
  format?: "number" | "percent" | "ms" | "bytes",
): string {
  switch (format) {
    case "percent":
      return `${value}%`;
    case "ms":
      return `${value} ms`;
    case "bytes":
      if (value >= 1_048_576) {
        return `${(value / 1_048_576).toFixed(1)} MB`;
      }
      if (value >= 1024) {
        return `${(value / 1024).toFixed(1)} KB`;
      }
      return `${value} B`;
    default:
      return value.toLocaleString("pt-BR");
  }
}

function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
      <dt className="truncate text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="tnum mt-1 text-lg font-semibold">{value}</dd>
      {hint ? (
        <p className="mt-1 truncate text-xs text-[var(--text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

export default async function SiteDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ periodo?: string | string[] }>;
}) {
  const [session, resolvedParams, resolvedSearch] = await Promise.all([
    requireAdminSession(),
    params,
    searchParams,
  ]);

  const period = parsePeriodParam(resolvedSearch.periodo);
  const metrics = await getSiteDashboardMetrics(resolvedParams.slug, period);

  if (!metrics) {
    notFound();
  }

  const { site, health, access, snapshot } = metrics;
  const statusMeta = SITE_STATUS_META[health.status];
  const needsSnapshot =
    site.capabilities.users || site.capabilities.productMetrics;
  const maxRouteViews = access.topRoutes[0]?.views ?? 1;

  const payload = snapshot.payload;
  const usersData = site.capabilities.users ? payload?.users : undefined;
  const userList = site.capabilities.users ? payload?.userList : undefined;
  const productData = site.capabilities.productMetrics ? payload : undefined;
  const productSeries = productData?.series ?? [];
  const breakdowns = productData?.breakdowns ?? [];
  const adoption = productData?.adoption ?? [];
  // Primeira série alimenta o gráfico combinado de atividade; o resto vai ao grid.
  const activitySeries = usersData && productSeries[0] ? productSeries[0] : null;
  const restSeries = activitySeries ? productSeries.slice(1) : productSeries;

  const kpiTiles: Array<{ key: string; label: string; value: string; hint?: string }> = [];
  if (usersData) {
    kpiTiles.push(
      {
        key: "users-total",
        label: "Usuários totais",
        value: usersData.total.toLocaleString("pt-BR"),
      },
      {
        key: "users-7d",
        label: "Novos 7 dias",
        value: `+${usersData.last7d.toLocaleString("pt-BR")}`,
      },
      {
        key: "users-30d",
        label: "Novos 30 dias",
        value: `+${usersData.last30d.toLocaleString("pt-BR")}`,
      },
      {
        key: "users-onboarded",
        label: "Onboarded",
        value:
          usersData.onboardedPct !== undefined
            ? `${usersData.onboardedPct}%`
            : "—",
      },
      {
        key: "users-active",
        label: "Ativos 7d / 30d",
        value: `${usersData.active7d ?? "—"} / ${usersData.active30d ?? "—"}`,
      },
    );
  }
  kpiTiles.push(
    {
      key: "access-today",
      label: "Acessos hoje",
      value: access.today.toLocaleString("pt-BR"),
    },
    {
      key: "access-7d",
      label: "Acessos 7 dias",
      value: access.last7d.toLocaleString("pt-BR"),
    },
  );
  for (const kpi of productData?.kpis ?? []) {
    kpiTiles.push({
      key: `kpi-${kpi.key}`,
      label: kpi.label,
      value: formatKpiValue(kpi.value, kpi.format),
      hint: kpi.hint ?? undefined,
    });
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <PulseHeader
        username={session.username}
        sites={metrics.headerSites}
        currentSiteSlug={site.slug}
        period={period}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <Section>
          <Card>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-semibold tracking-tight">
                    {site.name}
                  </h2>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium",
                      statusMeta.badgeClass,
                    )}
                  >
                    <span
                      className={cn("h-2 w-2 rounded-full", statusMeta.dotClass)}
                      aria-hidden="true"
                    />
                    {statusMeta.label}
                  </span>
                  {health.currentLatencyMs !== null ? (
                    <span className="tnum rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-xs text-[var(--text-muted)]">
                      {health.currentLatencyMs} ms
                    </span>
                  ) : null}
                  {needsSnapshot ? (
                    <span className="rounded-md border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                      {payload ? "Snapshot de produto" : "Sem snapshot"}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <a
                    href={site.baseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[var(--acento)] hover:underline"
                  >
                    <span>{site.baseUrl}</span>
                    <ExternalLink
                      className="h-3.5 w-3.5"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </a>
                  {needsSnapshot ? (
                    <span
                      className={cn(
                        snapshot.isStale && "text-[var(--text-warn)]",
                      )}
                    >
                      · {formatRelativeMinutes(snapshot.fetchedAt)}
                    </span>
                  ) : null}
                </div>
              </div>

              {snapshot.lastError ? (
                <div
                  role="status"
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--text-warn)]/40 bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--text-warn)]"
                >
                  <AlertTriangle
                    className="h-4 w-4"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>Erro no snapshot: {snapshot.lastError}</span>
                </div>
              ) : null}
            </div>
          </Card>
        </Section>

        {needsSnapshot && (!payload || snapshot.isStale) ? (
          <Section>
            <AutoSnapshotRefresh slug={site.slug} />
          </Section>
        ) : null}

        {needsSnapshot && (!payload || snapshot.lastError) ? (
          <Section>
            <div
              role="status"
              className="flex flex-wrap items-start gap-3 rounded-xl border border-[var(--text-warn)]/40 bg-[var(--surface)] p-4 text-sm"
            >
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-warn)]"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-[var(--text)]">
                  {!payload
                    ? "Snapshot de produto ainda não disponível"
                    : "Última atualização do snapshot falhou"}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {snapshot.lastError
                    ? `Código de erro: ${snapshot.lastError}. Os dados de acessos e uptime continuam visíveis.`
                    : "Clique em Atualizar no topo para buscar o primeiro snapshot do aplicativo."}
                </p>
              </div>
            </div>
          </Section>
        ) : null}

        <Section>
          <Card>
            <CardHeader
              title="Indicadores"
              description="Usuários, acessos e KPIs do produto"
            />
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {kpiTiles.map((tile) => (
                <StatTile
                  key={tile.key}
                  label={tile.label}
                  value={tile.value}
                  hint={tile.hint}
                />
              ))}
            </dl>
          </Card>
        </Section>

        {usersData ? (
          <Section>
            <UserGrowthTimeline timeline={usersData.growthTimeline} />
          </Section>
        ) : null}

        <Section>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Acessos diários"
                description={`Pageviews por dia · ${access.periodTotal.toLocaleString("pt-BR")} no período`}
              />
              <SiteDailyAccessChart dailyViews={access.dailyViews} />
            </Card>

            {usersData ? (
              <UsersAndActivityChart
                dailyNew30d={usersData.dailyNew30d}
                activitySeries={activitySeries}
              />
            ) : null}

            {usersData?.segments && usersData.segments.length > 0 ? (
              <UserSegmentsChart segments={usersData.segments} />
            ) : null}

            {restSeries.map((ser) => (
              <ProductSeriesChart key={ser.key} series={ser} />
            ))}

            {breakdowns.map((bd) => (
              <ProductBreakdownChart key={bd.key} breakdown={bd} />
            ))}
          </div>
        </Section>

        <Section>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {adoption.length > 0 ? (
              <div className="min-w-0 lg:col-span-2">
                <Card className="h-full">
                  <CardHeader
                    title="Adoção de recursos"
                    description="Indicadores de uso e alertas de módulos"
                  />
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {adoption.map((item) => (
                      <div
                        key={item.key}
                        className={cn(
                          "min-w-0 rounded-lg border p-3.5",
                          item.tone === "danger"
                            ? "border-[var(--text-out)]/50 bg-[var(--surface-2)]"
                            : item.tone === "warn"
                              ? "border-[var(--text-warn)]/50 bg-[var(--surface-2)]"
                              : "border-[var(--border)] bg-[var(--surface-2)]",
                        )}
                      >
                        <dt className="truncate text-xs text-[var(--text-muted)]">
                          {item.label}
                        </dt>
                        <dd
                          className={cn(
                            "tnum mt-1 text-xl font-semibold",
                            item.tone === "danger"
                              ? "text-[var(--text-out)]"
                              : item.tone === "warn"
                                ? "text-[var(--text-warn)]"
                                : item.tone === "ok"
                                  ? "text-[var(--text-in)]"
                                  : "text-[var(--text)]",
                          )}
                        >
                          {item.value.toLocaleString("pt-BR")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              </div>
            ) : null}

            <div className="min-w-0 lg:col-span-1">
              <Card className="h-full">
                <CardHeader
                  title="Top 10 páginas"
                  description="Rotas mais acessadas no período"
                />
                {access.topRoutes.length === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    Nenhuma rota registrada no período.
                  </p>
                ) : (
                  <ol className="divide-y divide-[var(--border)]">
                    {access.topRoutes.map((item, idx) => {
                      const barPct = Math.max(
                        4,
                        Math.round((item.views / maxRouteViews) * 100),
                      );
                      return (
                        <li
                          key={item.route}
                          className="space-y-1.5 py-2.5 text-sm first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="tnum w-5 shrink-0 font-mono text-xs text-[var(--text-muted)]">
                                {idx + 1}.
                              </span>
                              <span className="truncate font-mono text-xs text-[var(--text)]">
                                {item.route}
                              </span>
                            </div>
                            <span className="tnum shrink-0 font-mono text-xs font-semibold">
                              {item.views.toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <div className="ml-8 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                            <div
                              className="h-full rounded-full bg-[var(--acento)]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Card>
            </div>
          </div>
        </Section>

        {userList ? (
          <Section>
            <UsersTable userList={userList} />
          </Section>
        ) : null}

        <Section>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="h-full">
              <CardHeader
                title="Saúde e uptime"
                description={
                  site.healthUrl
                    ? "Monitoramento HTTP periódico"
                    : "Health check não configurado para este site"
                }
              />

              <dl className="mb-4 grid grid-cols-3 gap-3">
                <StatTile
                  label="24h"
                  value={health.uptime24h !== null ? `${health.uptime24h}%` : "—"}
                />
                <StatTile
                  label="7 dias"
                  value={health.uptime7d !== null ? `${health.uptime7d}%` : "—"}
                />
                <StatTile
                  label="30 dias"
                  value={health.uptime30d !== null ? `${health.uptime30d}%` : "—"}
                />
              </dl>

              {health.recentIncidents.length > 0 ? (
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <h3 className="text-xs font-medium text-[var(--text-muted)]">
                    Últimos incidentes HTTP
                  </h3>
                  <ul className="space-y-1.5 text-xs">
                    {health.recentIncidents.slice(0, 5).map((inc) => (
                      <li
                        key={inc.id}
                        className="flex items-center justify-between gap-2 text-[var(--text-out)]"
                      >
                        <span className="truncate font-mono">
                          {inc.errorCode ?? "bad_status"}
                          {inc.statusCode ? ` (HTTP ${inc.statusCode})` : ""}
                        </span>
                        <span className="tnum shrink-0 font-mono text-[var(--text-muted)]">
                          {formatDateTimePtBr(inc.checkedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>

            <Card className="h-full">
              <CardHeader
                title="Latência"
                description="Últimos pings HTTP do health check"
              />
              <SiteLatencyChart pings={health.recentPings} />
            </Card>
          </div>
        </Section>
      </main>
    </div>
  );
}

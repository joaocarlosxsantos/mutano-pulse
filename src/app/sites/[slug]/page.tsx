import { AlertTriangle, ExternalLink } from "lucide-react";
import { notFound } from "next/navigation";
import { SITE_STATUS_META } from "@/components/pulse/color-tokens";
import { PulseHeader } from "@/components/pulse/pulse-header";
import {
  ProductBreakdownChart,
  ProductSeriesChart,
  SiteDailyAccessChart,
  SiteLatencyChart,
  UserGrowthTimeline,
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

        <Section>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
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
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">24h</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {health.uptime24h !== null ? `${health.uptime24h}%` : "—"}
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">7 dias</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {health.uptime7d !== null ? `${health.uptime7d}%` : "—"}
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">30 dias</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {health.uptime30d !== null ? `${health.uptime30d}%` : "—"}
                    </dd>
                  </div>
                </dl>

                <SiteLatencyChart pings={health.recentPings} />

                {health.recentIncidents.length > 0 ? (
                  <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
                    <h3 className="text-xs font-medium text-[var(--text-muted)]">
                      Últimos incidentes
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
            </div>

            <div className="min-w-0 lg:col-span-7">
              <Card className="h-full">
                <CardHeader
                  title="Acessos no período"
                  description="Telemetria de pageviews sem PII"
                />

                <dl className="mb-4 grid grid-cols-3 gap-3">
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">Hoje</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {access.today.toLocaleString("pt-BR")}
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">7 dias</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {access.last7d.toLocaleString("pt-BR")}
                    </dd>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <dt className="text-xs text-[var(--text-muted)]">Período</dt>
                    <dd className="tnum mt-1 text-lg font-semibold">
                      {access.periodTotal.toLocaleString("pt-BR")}
                    </dd>
                  </div>
                </dl>

                <SiteDailyAccessChart dailyViews={access.dailyViews} />
              </Card>
            </div>
          </div>
        </Section>

        <Section>
          <Card>
            <CardHeader
              title="Top 10 rotas"
              description="Rotas mais acessadas no período selecionado"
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
        </Section>

        {needsSnapshot && (!snapshot.payload || snapshot.lastError) ? (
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
                  {!snapshot.payload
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

        {site.capabilities.users && snapshot.payload?.users ? (
          <Section className="space-y-6">
            <Card>
              <CardHeader
                title="Resumo de usuários"
                description="Métricas consolidadas do último snapshot"
              />
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">Total</dt>
                  <dd className="tnum mt-1 text-xl font-semibold">
                    {snapshot.payload.users.total.toLocaleString("pt-BR")}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">Hoje</dt>
                  <dd className="tnum mt-1 text-xl font-semibold">
                    +{snapshot.payload.users.today.toLocaleString("pt-BR")}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">7 dias</dt>
                  <dd className="tnum mt-1 text-xl font-semibold">
                    +{snapshot.payload.users.last7d.toLocaleString("pt-BR")}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">30 dias</dt>
                  <dd className="tnum mt-1 text-xl font-semibold">
                    +{snapshot.payload.users.last30d.toLocaleString("pt-BR")}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">
                    Onboarded
                  </dt>
                  <dd className="tnum mt-1 text-xl font-semibold">
                    {snapshot.payload.users.onboardedPct !== undefined
                      ? `${snapshot.payload.users.onboardedPct}%`
                      : "—"}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <dt className="text-xs text-[var(--text-muted)]">
                    Ativos 7d / 30d
                  </dt>
                  <dd className="tnum mt-1 text-base font-semibold">
                    {snapshot.payload.users.active7d ?? "—"} /{" "}
                    {snapshot.payload.users.active30d ?? "—"}
                  </dd>
                </div>
              </dl>
            </Card>

            <UserGrowthTimeline
              timeline={snapshot.payload.users.growthTimeline}
            />

            {snapshot.payload.userList ? (
              <UsersTable userList={snapshot.payload.userList} />
            ) : null}
          </Section>
        ) : null}

        {site.capabilities.productMetrics && snapshot.payload ? (
          <Section className="space-y-6">
            {snapshot.payload.kpis && snapshot.payload.kpis.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {snapshot.payload.kpis.map((kpi) => (
                  <Card key={kpi.key}>
                    <p className="text-xs font-medium text-[var(--text-muted)]">
                      {kpi.label}
                    </p>
                    <p className="tnum mt-2 text-2xl font-semibold">
                      {formatKpiValue(kpi.value, kpi.format)}
                    </p>
                    {kpi.hint ? (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {kpi.hint}
                      </p>
                    ) : null}
                  </Card>
                ))}
              </div>
            ) : null}

            {snapshot.payload.series && snapshot.payload.series.length > 0 ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {snapshot.payload.series.map((ser) => (
                  <ProductSeriesChart key={ser.key} series={ser} />
                ))}
              </div>
            ) : null}

            {snapshot.payload.breakdowns &&
            snapshot.payload.breakdowns.length > 0 ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {snapshot.payload.breakdowns.map((bd) => (
                  <ProductBreakdownChart key={bd.key} breakdown={bd} />
                ))}
              </div>
            ) : null}

            {snapshot.payload.adoption &&
            snapshot.payload.adoption.length > 0 ? (
              <Card>
                <CardHeader
                  title="Adoção de recursos"
                  description="Indicadores de uso e alertas de módulos"
                />
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {snapshot.payload.adoption.map((item) => (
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
            ) : null}
          </Section>
        ) : null}
      </main>
    </div>
  );
}

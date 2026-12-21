import { AlertTriangle, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { SITE_STATUS_META } from "@/components/pulse/color-tokens";
import { OverviewCharts } from "@/components/pulse/overview-charts";
import { PulseHeader } from "@/components/pulse/pulse-header";
import { Card, CardHeader, Section } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { requireAdminSession } from "@/server/admin/auth";
import {
  getOverviewDashboardMetrics,
  parsePeriodParam,
} from "@/server/dashboard/metrics";

export const dynamic = "force-dynamic";

function formatDateTimePtBr(iso: string | null): string {
  if (!iso) return "—";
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

function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string | string[] }>;
}) {
  const [session, resolvedParams] = await Promise.all([
    requireAdminSession(),
    searchParams,
  ]);

  const period = parsePeriodParam(resolvedParams.periodo);
  const metrics = await getOverviewDashboardMetrics(period);
  const maxRouteViews = metrics.topRoutes[0]?.views ?? 1;

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <PulseHeader
        username={session.username}
        sites={metrics.headerSites}
        period={period}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {!metrics.dbAvailable ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--text-warn)]/40 bg-[var(--surface)] p-4 text-sm text-[var(--text-warn)]"
          >
            Banco de dados indisponível no momento. Exibindo estado degradado.
          </div>
        ) : null}

        <Section aria-label="Indicadores consolidados">
          <div className="grid grid-cols-1 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            <div className="min-w-0 p-5">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Sites monitorados
              </p>
              <p className="tnum mt-2 text-2xl font-semibold tracking-tight">
                {metrics.kpis.sitesTotal}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                <span className="text-[var(--text-in)]">
                  {metrics.kpis.sitesOnline} online
                </span>
                {" · "}
                <span
                  className={cn(
                    metrics.kpis.sitesWithAlert > 0 && "text-[var(--text-out)]",
                  )}
                >
                  {metrics.kpis.sitesWithAlert} com alerta
                </span>
              </p>
            </div>

            <div className="min-w-0 border-t border-[var(--border)] p-5 sm:border-t-0 sm:border-l lg:border-l-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Acessos no período
              </p>
              <p className="tnum mt-2 text-2xl font-semibold tracking-tight">
                {metrics.kpis.viewsInPeriod.toLocaleString("pt-BR")}
              </p>
              <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                {metrics.kpis.viewsVariationPct !== null ? (
                  <span
                    className={cn(
                      metrics.kpis.viewsVariationPct >= 0
                        ? "text-[var(--text-in)]"
                        : "text-[var(--text-out)]",
                    )}
                  >
                    {metrics.kpis.viewsVariationPct >= 0 ? "+" : ""}
                    {metrics.kpis.viewsVariationPct}% vs período anterior
                  </span>
                ) : (
                  "Sem base anterior para comparação"
                )}
              </p>
            </div>

            <div className="min-w-0 border-t border-[var(--border)] p-5 lg:border-t-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Usuários totais
              </p>
              <p className="tnum mt-2 text-2xl font-semibold tracking-tight">
                {metrics.kpis.usersTotal.toLocaleString("pt-BR")}
              </p>
              <p className="tnum mt-1 text-xs text-[var(--text-muted)]">
                {metrics.kpis.usersSiteCount > 0
                  ? `Ativos 30d: ${metrics.kpis.usersActive30d.toLocaleString("pt-BR")} · ${metrics.kpis.usersSiteCount} ${metrics.kpis.usersSiteCount === 1 ? "app" : "apps"}`
                  : "Nenhum app com métricas de usuários"}
              </p>
            </div>

            <div className="min-w-0 border-t border-[var(--border)] p-5 sm:border-l lg:border-t-0 lg:border-l-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Uptime 24h
              </p>
              <p className="tnum mt-2 text-2xl font-semibold tracking-tight">
                {metrics.kpis.avgUptime24h !== null
                  ? `${metrics.kpis.avgUptime24h}%`
                  : "—"}
              </p>
              <p className="tnum mt-1 font-mono text-xs text-[var(--text-muted)]">
                {metrics.kpis.avgLatencyMs !== null
                  ? `Latência média: ${metrics.kpis.avgLatencyMs} ms`
                  : "Sem pings HTTP recentes"}
              </p>
            </div>
          </div>
        </Section>

        <Section>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <OverviewCharts
                series={metrics.comparativeSeries}
                sites={metrics.sites}
                period={period}
              />
            </div>

            <div className="min-w-0 lg:col-span-4">
              <Card className="h-full">
                <CardHeader
                  title="Incidentes recentes"
                  description="Health checks, snapshots e alertas"
                />
                {metrics.incidents.length === 0 ? (
                  <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-center text-sm text-[var(--text-in)]">
                    Nenhum incidente recente registrado.
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border)]">
                    {metrics.incidents.map((inc) => (
                      <li
                        key={inc.id}
                        className="flex min-w-0 items-start justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <AlertTriangle
                            strokeWidth={1.5}
                            className={cn(
                              "mt-0.5 h-4 w-4 shrink-0",
                              inc.severity === "danger"
                                ? "text-[var(--text-out)]"
                                : "text-[var(--text-warn)]",
                            )}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/sites/${encodeURIComponent(inc.siteSlug)}?periodo=${period}`}
                                className="font-medium text-[var(--text)] hover:text-[var(--acento)]"
                              >
                                {inc.siteName}
                              </Link>
                              <span className="text-xs text-[var(--text-muted)]">
                                · {inc.title}
                              </span>
                            </div>
                            <p className="truncate font-mono text-xs text-[var(--text-muted)]">
                              {inc.detail}
                            </p>
                          </div>
                        </div>
                        <span className="tnum shrink-0 font-mono text-xs text-[var(--text-muted)]">
                          {formatDateTimePtBr(inc.occurredAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        </Section>

        <Section>
          <Card>
            <CardHeader
              title="Sites monitorados"
              description="Selecione um site para abrir a visão individual"
              action={
                <Link
                  href="/sites"
                  className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-3)]"
                >
                  Configurar sites
                </Link>
              }
            />

            {metrics.sites.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-8 text-center">
                <p className="text-sm text-[var(--text-muted)]">
                  Nenhum site ativo cadastrado ainda.
                </p>
                <Link
                  href="/sites"
                  className="inline-flex min-h-11 md:min-h-9 items-center rounded-lg bg-[var(--acento)] px-4 text-sm font-medium text-[var(--on-acento)] transition-opacity duration-150 hover:opacity-90"
                >
                  Cadastrar primeiro site
                </Link>
              </div>
            ) : (
              <>
                <div className="space-y-3 md:hidden">
                  {metrics.sites.map((site) => {
                    const statusMeta = SITE_STATUS_META[site.status];
                    const href = `/sites/${encodeURIComponent(site.slug)}?periodo=${period}`;
                    return (
                      <Link
                        key={site.id}
                        href={href}
                        className="block min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-4 transition-colors duration-150 hover:bg-[var(--surface-3)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--text)]">
                              {site.name}
                            </p>
                            <p className="truncate font-mono text-xs text-[var(--text-muted)]">
                              {formatHost(site.baseUrl)}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium",
                              statusMeta.badgeClass,
                            )}
                          >
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full",
                                statusMeta.dotClass,
                              )}
                              aria-hidden="true"
                            />
                            {statusMeta.label}
                          </span>
                        </div>

                        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <dt className="text-[var(--text-muted)]">
                              Uptime 24h
                            </dt>
                            <dd className="tnum font-medium">
                              {site.uptime24h !== null
                                ? `${site.uptime24h}%`
                                : "—"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--text-muted)]">
                              Acessos
                            </dt>
                            <dd className="tnum font-medium">
                              {site.viewsInPeriod.toLocaleString("pt-BR")}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--text-muted)]">
                              Usuários
                            </dt>
                            <dd className="tnum font-medium">
                              {site.usersTotal !== null
                                ? site.usersTotal.toLocaleString("pt-BR")
                                : "—"}
                            </dd>
                          </div>
                        </dl>
                      </Link>
                    );
                  })}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-xs text-[var(--text-muted)]">
                        <th className="py-2.5 pr-4 font-medium">Site</th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 pr-4 font-medium text-right">
                          Latência
                        </th>
                        <th className="py-2.5 pr-4 font-medium text-right">
                          Uptime 24h
                        </th>
                        <th className="py-2.5 pr-4 font-medium text-right">
                          Acessos
                        </th>
                        <th className="py-2.5 pr-4 font-medium text-right">
                          Usuários
                        </th>
                        <th className="py-2.5 pr-4 font-medium">Snapshot</th>
                        <th className="py-2.5 text-right font-medium">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {metrics.sites.map((site) => {
                        const statusMeta = SITE_STATUS_META[site.status];
                        const href = `/sites/${encodeURIComponent(site.slug)}?periodo=${period}`;
                        return (
                          <tr
                            key={site.id}
                            className="transition-colors duration-150 hover:bg-[var(--surface-2)]/60"
                          >
                            <td className="py-3 pr-4">
                              <Link
                                href={href}
                                className="block font-medium text-[var(--text)] hover:text-[var(--acento)]"
                              >
                                {site.name}
                              </Link>
                              <span className="font-mono text-xs text-[var(--text-muted)]">
                                {formatHost(site.baseUrl)}
                              </span>
                            </td>
                            <td className="py-3 pr-4">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium",
                                  statusMeta.badgeClass,
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-2 w-2 rounded-full",
                                    statusMeta.dotClass,
                                  )}
                                  aria-hidden="true"
                                />
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="tnum py-3 pr-4 text-right font-mono text-xs text-[var(--text-muted)]">
                              {site.latencyMs !== null
                                ? `${site.latencyMs} ms`
                                : "—"}
                            </td>
                            <td className="tnum py-3 pr-4 text-right font-mono text-xs">
                              {site.uptime24h !== null
                                ? `${site.uptime24h}%`
                                : "—"}
                            </td>
                            <td className="tnum py-3 pr-4 text-right font-medium">
                              {site.viewsInPeriod.toLocaleString("pt-BR")}
                            </td>
                            <td className="tnum py-3 pr-4 text-right">
                              {site.usersTotal !== null
                                ? site.usersTotal.toLocaleString("pt-BR")
                                : "—"}
                            </td>
                            <td className="tnum py-3 pr-4 font-mono text-xs text-[var(--text-muted)]">
                              {site.snapshotLastError ? (
                                <span className="text-[var(--text-warn)]">
                                  Erro: {site.snapshotLastError}
                                </span>
                              ) : (
                                formatDateTimePtBr(site.snapshotFetchedAt)
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <Link
                                href={href}
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:bg-[var(--surface-3)]"
                              >
                                <span>Abrir</span>
                                <ArrowUpRight
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </Section>

        <Section>
          <Card>
            <CardHeader
              title="Top 10 rotas (cross-site)"
              description="Páginas mais acessadas no período"
            />
            {metrics.topRoutes.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                Nenhuma rota registrada no período.
              </p>
            ) : (
              <ol className="divide-y divide-[var(--border)]">
                {metrics.topRoutes.map((item, idx) => {
                  const barPct = Math.max(
                    4,
                    Math.round((item.views / maxRouteViews) * 100),
                  );
                  return (
                    <li
                      key={`${item.siteId}-${item.route}`}
                      className="space-y-1.5 py-2.5 text-sm first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="tnum w-5 shrink-0 font-mono text-xs text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                          <Link
                            href={`/sites/${encodeURIComponent(item.siteSlug)}?periodo=${period}`}
                            className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-xs font-medium text-[var(--text)] transition-colors duration-150 hover:border-[var(--acento)]"
                          >
                            {item.siteName}
                          </Link>
                          <span className="truncate font-mono text-xs text-[var(--text)]">
                            {item.route}
                          </span>
                        </div>
                        <span className="tnum shrink-0 font-mono text-xs font-semibold text-[var(--text)]">
                          {item.views.toLocaleString("pt-BR")}
                        </span>
                      </div>
                      <div className="ml-7 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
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
      </main>
    </div>
  );
}

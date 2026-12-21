"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type {
  ComparativeDailyPoint,
  OverviewSiteSummary,
  PeriodKey,
} from "@/server/dashboard/metrics";
import {
  formatShortDayPtBr,
  getSiteColorVar,
} from "./color-tokens";
import { useIsClient } from "./use-is-client";

export interface OverviewChartsProps {
  series: ComparativeDailyPoint[];
  sites: OverviewSiteSummary[];
  period: PeriodKey;
}

const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "hoje",
  "7d": "últimos 7 dias",
  "30d": "últimos 30 dias",
  "90d": "últimos 90 dias",
};

const AXIS_TICK = {
  fill: "var(--text-muted)",
  fontSize: 11,
  fontFamily: "var(--font-mono)",
} as const;

const TOOLTIP_STYLE = {
  backgroundColor: "var(--surface)",
  borderColor: "var(--border)",
  borderRadius: "8px",
  color: "var(--text)",
  fontSize: "12px",
  fontFamily: "var(--font-mono)",
} as const;

export function OverviewCharts({ series, sites, period }: OverviewChartsProps) {
  const isClient = useIsClient();
  const [mode, setMode] = useState<"total" | "by_site">("total");

  const hasData = series.some((pt) => pt.total > 0);

  return (
    <Card className="h-full">
      <CardHeader
        title="Acessos comparativos"
        description={`Pageviews sem PII (${PERIOD_LABELS[period]})`}
        action={
          <div
            role="group"
            aria-label="Modo de exibição do gráfico"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={mode === "total"}
              onClick={() => setMode("total")}
              className={cn(
                "min-h-10 md:min-h-8 rounded-md px-3 text-xs font-medium transition-colors duration-150 cursor-pointer",
                mode === "total"
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              Total
            </button>
            <button
              type="button"
              aria-pressed={mode === "by_site"}
              onClick={() => setMode("by_site")}
              className={cn(
                "min-h-10 md:min-h-8 rounded-md px-3 text-xs font-medium transition-colors duration-150 cursor-pointer",
                mode === "by_site"
                  ? "bg-[var(--acento)] text-[var(--on-acento)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              Por site
            </button>
          </div>
        }
      />

      {!hasData ? (
        <div className="flex h-72 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-center text-sm text-[var(--text-muted)]">
          Nenhum acesso registrado no período selecionado.
        </div>
      ) : !isClient ? (
        <div className="h-72 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            {mode === "total" ? (
              <AreaChart
                data={series}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="pulseTotalViews" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--acento)" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="var(--acento)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  strokeOpacity={0.8}
                />
                <XAxis
                  dataKey="day"
                  tickFormatter={formatShortDayPtBr}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border)" }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelFormatter={(label) => `Dia ${formatShortDayPtBr(String(label))}`}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="Total de acessos"
                  stroke="var(--acento)"
                  strokeWidth={2}
                  fill="url(#pulseTotalViews)"
                />
              </AreaChart>
            ) : (
              <BarChart
                data={series}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  strokeOpacity={0.8}
                />
                <XAxis
                  dataKey="day"
                  tickFormatter={formatShortDayPtBr}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border)" }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelFormatter={(label) => `Dia ${formatShortDayPtBr(String(label))}`}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                {sites.map((site) => (
                  <Bar
                    key={site.id}
                    dataKey={(row: ComparativeDailyPoint) =>
                      row.bySite[site.slug] ?? 0
                    }
                    name={site.name}
                    stackId="views"
                    fill={getSiteColorVar(site.colorToken)}
                    radius={[2, 2, 0, 0]}
                  />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

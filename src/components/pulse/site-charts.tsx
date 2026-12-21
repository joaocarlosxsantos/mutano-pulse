"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type { PulseProductSnapshotV1 } from "@/lib/pulse-snapshot";
import type {
  DailyAccessPoint,
  SitePingPoint,
  UserGrowthPoint,
} from "@/server/dashboard/metrics";
import { formatShortDayPtBr } from "./color-tokens";
import { useIsClient } from "./use-is-client";

const AXIS_TICK = {
  fill: "var(--text-muted)",
  fontSize: 11,
  fontFamily: "var(--font-mono)",
} as const;

const AXIS_TICK_SM = {
  fill: "var(--text-muted)",
  fontSize: 10,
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

export function SiteLatencyChart({ pings }: { pings: SitePingPoint[] }) {
  const isClient = useIsClient();

  if (pings.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-3 text-xs text-[var(--text-muted)]">
        Sem histórico de pings HTTP ainda.
      </div>
    );
  }

  if (!isClient) {
    return <div className="h-40 rounded-lg bg-[var(--surface-2)]" />;
  }

  return (
    <div className="h-40 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={pings} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="pulseLatencyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--text-info)" stopOpacity={0.18} />
              <stop offset="95%" stopColor="var(--text-info)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            strokeDasharray="3 3"
            stroke="var(--border)"
            strokeOpacity={0.8}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_SM}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
          />
          <YAxis
            unit="ms"
            tick={AXIS_TICK_SM}
            tickLine={false}
            axisLine={false}
            width={46}
          />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Area
            type="monotone"
            dataKey="latencyMs"
            name="Latência (ms)"
            stroke="var(--text-info)"
            strokeWidth={2}
            fill="url(#pulseLatencyGrad)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SiteDailyAccessChart({
  dailyViews,
}: {
  dailyViews: DailyAccessPoint[];
}) {
  const isClient = useIsClient();
  const hasViews = dailyViews.some((d) => d.views > 0);

  if (!hasViews) {
    return (
      <div className="flex h-60 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
        Sem pageviews registrados neste período.
      </div>
    );
  }

  if (!isClient) {
    return <div className="h-60 rounded-lg bg-[var(--surface-2)]" />;
  }

  return (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={dailyViews}
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id="pulseSiteViews" x1="0" y1="0" x2="0" y2="1">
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
                minTickGap={56}
                interval="preserveStartEnd"
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
          />
          <YAxis
            allowDecimals={false}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={42}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelFormatter={(label) => `Dia ${formatShortDayPtBr(String(label))}`}
          />
          <Area
            type="monotone"
            dataKey="views"
            name="Acessos"
            stroke="var(--acento)"
            strokeWidth={2}
            fill="url(#pulseSiteViews)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

type GrowthRange = "7d" | "30d" | "90d" | "all";

const GROWTH_RANGES: ReadonlyArray<{ key: GrowthRange; label: string }> = [
  { key: "7d", label: "7d" },
  { key: "30d", label: "30d" },
  { key: "90d", label: "90d" },
  { key: "all", label: "Tudo" },
];

export function UserGrowthTimeline({
  timeline,
}: {
  timeline: UserGrowthPoint[];
}) {
  const isClient = useIsClient();
  const [range, setRange] = useState<GrowthRange>(
    timeline.length > 0 ? "all" : "30d",
  );

  const visiblePoints =
    range === "all"
      ? timeline
      : timeline.slice(-(range === "7d" ? 7 : range === "30d" ? 30 : 90));

  const latestTotal =
    visiblePoints.length > 0
      ? visiblePoints[visiblePoints.length - 1].totalUsers
      : 0;
  const newInWindow = visiblePoints.reduce((acc, p) => acc + p.newUsers, 0);
  const firstPoint = visiblePoints[0];
  const baseBeforeWindow = firstPoint
    ? Math.max(0, firstPoint.totalUsers - firstPoint.newUsers)
    : 0;
  const growthPct =
    baseBeforeWindow > 0
      ? Math.round((newInWindow / baseBeforeWindow) * 1000) / 10
      : null;

  return (
    <Card>
      <CardHeader
        title="Crescimento de usuários"
        description="Total acumulado e novos cadastros diários"
        action={
          <div
            role="group"
            aria-label="Janela de crescimento de usuários"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
          >
            {GROWTH_RANGES.map((opt) => (
              <button
                key={opt.key}
                type="button"
                aria-pressed={range === opt.key}
                onClick={() => setRange(opt.key)}
                className={cn(
                  "min-h-10 md:min-h-8 rounded-md px-3 text-xs font-medium transition-colors duration-150 cursor-pointer",
                  range === opt.key
                    ? "bg-[var(--acento)] text-[var(--on-acento)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text)]",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
      />

      {timeline.length >= 365 ? (
        <p className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-warn)]">
          Exibindo os últimos 365 dias da linha do tempo (baseline acumulado preservado).
        </p>
      ) : null}

      <dl className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
          <dt className="text-xs text-[var(--text-muted)]">Total acumulado</dt>
          <dd className="tnum mt-1 text-xl font-semibold">
            {latestTotal.toLocaleString("pt-BR")}
          </dd>
        </div>
        <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
          <dt className="text-xs text-[var(--text-muted)]">
            Novos ({range === "all" ? "histórico" : range})
          </dt>
          <dd className="tnum mt-1 text-xl font-semibold text-[var(--text-in)]">
            +{newInWindow.toLocaleString("pt-BR")}
          </dd>
        </div>
        <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
          <dt className="text-xs text-[var(--text-muted)]">Crescimento</dt>
          <dd className="tnum mt-1 text-xl font-semibold">
            {growthPct !== null ? `+${growthPct}%` : "—"}
          </dd>
        </div>
      </dl>

      {visiblePoints.length === 0 ? (
        <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
          Sem dados de crescimento disponíveis no snapshot.
        </div>
      ) : !isClient ? (
        <div className="h-64 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={visiblePoints}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id="pulseUserTotal" x1="0" y1="0" x2="0" y2="1">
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
                minTickGap={56}
                interval="preserveStartEnd"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                yAxisId="left"
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={42}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={36}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(label) => `Dia ${formatShortDayPtBr(String(label))}`}
              />
              <Bar
                yAxisId="right"
                dataKey="newUsers"
                name="Novos usuários"
                fill="var(--text-info)"
                radius={[3, 3, 0, 0]}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="totalUsers"
                name="Total acumulado"
                stroke="var(--acento)"
                strokeWidth={2}
                fill="url(#pulseUserTotal)"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function ProductSeriesChart({
  series,
}: {
  series: NonNullable<PulseProductSnapshotV1["series"]>[number];
}) {
  const isClient = useIsClient();

  return (
    <Card>
      <CardHeader title={series.title} description={series.subtitle} />
      {series.points.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
          Sem pontos registrados.
        </div>
      ) : !isClient ? (
        <div className="h-48 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={series.points}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient
                  id={`grad-${series.key}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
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
                minTickGap={56}
                interval="preserveStartEnd"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                allowDecimals={false}
                unit={series.unit ? ` ${series.unit}` : undefined}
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
                dataKey="value"
                name={series.title}
                stroke="var(--acento)"
                strokeWidth={2}
                fill={`url(#grad-${series.key})`}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function ProductBreakdownChart({
  breakdown,
}: {
  breakdown: NonNullable<PulseProductSnapshotV1["breakdowns"]>[number];
}) {
  const isClient = useIsClient();

  return (
    <Card>
      <CardHeader title={breakdown.title} description={breakdown.subtitle} />
      {breakdown.items.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
          Sem itens de distribuição.
        </div>
      ) : !isClient ? (
        <div className="h-48 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={breakdown.items}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke="var(--border)"
                strokeOpacity={0.8}
              />
              <XAxis
                dataKey="label"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar
                dataKey="count"
                name="Quantidade"
                fill="var(--text-info)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

type DailyPoint = { day: string; count: number };
type SeriesPoint = { day: string; value: number };

export function UsersAndActivityChart({
  dailyNew30d,
  activitySeries,
}: {
  dailyNew30d: DailyPoint[];
  activitySeries: NonNullable<PulseProductSnapshotV1["series"]>[number] | null;
}) {
  const isClient = useIsClient();

  const activityByDay = new Map<string, number>(
    (activitySeries?.points ?? []).map((p: SeriesPoint) => [p.day, p.value]),
  );
  const days = new Set<string>([
    ...dailyNew30d.map((p) => p.day),
    ...activityByDay.keys(),
  ]);
  const data = [...days]
    .sort()
    .map((day) => {
      const newUser = dailyNew30d.find((p) => p.day === day);
      return {
        day,
        newUsers: newUser?.count ?? 0,
        activity: activityByDay.get(day) ?? null,
      };
    });

  return (
    <Card>
      <CardHeader
        title="Usuários novos e atividade"
        description={
          activitySeries
            ? `Cadastros diários (30 dias) e ${activitySeries.title.toLowerCase()}`
            : "Cadastros diários (30 dias)"
        }
      />
      {data.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
          Sem dados diários no período.
        </div>
      ) : !isClient ? (
        <div className="h-48 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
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
                minTickGap={56}
                interval="preserveStartEnd"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                yAxisId="users"
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              {activitySeries ? (
                <YAxis
                  yAxisId="activity"
                  orientation="right"
                  allowDecimals={false}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
              ) : null}
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(label) => `Dia ${formatShortDayPtBr(String(label))}`}
              />
              {activitySeries ? (
                <Bar
                  yAxisId="activity"
                  dataKey="activity"
                  name={activitySeries.title}
                  fill="var(--text-info)"
                  fillOpacity={0.6}
                  radius={[4, 4, 0, 0]}
                />
              ) : null}
              <Line
                yAxisId="users"
                type="monotone"
                dataKey="newUsers"
                name="Novos usuários"
                stroke="var(--acento)"
                strokeWidth={2}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function UserSegmentsChart({
  segments,
}: {
  segments: NonNullable<PulseProductSnapshotV1["users"]>["segments"];
}) {
  const isClient = useIsClient();
  const items = segments ?? [];

  return (
    <Card>
      <CardHeader
        title="Segmentos de usuários"
        description="Distribuição por segmento do último snapshot"
      />
      {items.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)]/50 p-4 text-sm text-[var(--text-muted)]">
          Sem segmentos informados.
        </div>
      ) : !isClient ? (
        <div className="h-48 rounded-lg bg-[var(--surface-2)]" />
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={items}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke="var(--border)"
                strokeOpacity={0.8}
              />
              <XAxis
                dataKey="label"
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
              />
              <YAxis
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar
                dataKey="count"
                name="Usuários"
                fill="var(--acento)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

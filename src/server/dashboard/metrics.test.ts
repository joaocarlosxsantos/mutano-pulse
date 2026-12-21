import { describe, expect, it } from "vitest";
import type { PulseProductSnapshotV1 } from "@/lib/pulse-snapshot";
import {
  buildComparativeDailySeries,
  buildCumulativeUserGrowth,
  buildLastNDaysKeys,
  computeSiteStatus,
  computeUptimePct,
  computeVariationPct,
  extractAdoptionAlerts,
  extractAdoptionHighlights,
  extractProductKpis,
  fillDailyViews,
  MAX_GROWTH_TIMELINE_DAYS,
  parsePeriodParam,
  periodToDays,
} from "./metrics";

describe("dashboard metrics pure helpers", () => {
  it("parses period params with safe fallback to 30d", () => {
    expect(parsePeriodParam("today")).toBe("today");
    expect(parsePeriodParam("7d")).toBe("7d");
    expect(parsePeriodParam("30d")).toBe("30d");
    expect(parsePeriodParam("90d")).toBe("90d");
    expect(parsePeriodParam(["7d", "90d"])).toBe("7d");
    expect(parsePeriodParam("invalid")).toBe("30d");
    expect(parsePeriodParam(undefined)).toBe("30d");
    expect(parsePeriodParam(null)).toBe("30d");
  });

  it("maps period keys to day counts", () => {
    expect(periodToDays("today")).toBe(1);
    expect(periodToDays("7d")).toBe(7);
    expect(periodToDays("30d")).toBe(30);
    expect(periodToDays("90d")).toBe(90);
  });

  it("builds ascending UTC day keys", () => {
    const now = new Date("2026-12-21T15:30:00.000Z");
    expect(buildLastNDaysKeys(1, now)).toEqual(["2026-12-21"]);
    expect(buildLastNDaysKeys(3, now)).toEqual([
      "2026-12-19",
      "2026-12-20",
      "2026-12-21",
    ]);
  });

  it("fills missing days with zero views", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    const filled = fillDailyViews(
      [
        { day: "2026-12-19", views: 10 },
        { day: "2026-12-21", views: 25 },
      ],
      4,
      now,
    );

    expect(filled).toEqual([
      { day: "2026-12-18", views: 0 },
      { day: "2026-12-19", views: 10 },
      { day: "2026-12-20", views: 0 },
      { day: "2026-12-21", views: 25 },
    ]);
  });

  it("builds comparative multi-site series without any 'ref' key", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");
    const series = buildComparativeDailySeries(
      [
        { id: "s1", slug: "mutano-contas" },
        { id: "s2", slug: "portfolio" },
      ],
      [
        { siteId: "s1", day: "2026-12-20", views: 14 },
        { siteId: "s2", day: "2026-12-20", views: 6 },
        { siteId: "s1", day: "2026-12-21", views: 9 },
        { siteId: "unknown", day: "2026-12-21", views: 99 },
      ],
      3,
      now,
    );

    expect(series).toEqual([
      {
        day: "2026-12-19",
        total: 0,
        bySite: { "mutano-contas": 0, portfolio: 0 },
      },
      {
        day: "2026-12-20",
        total: 20,
        bySite: { "mutano-contas": 14, portfolio: 6 },
      },
      {
        day: "2026-12-21",
        total: 9,
        bySite: { "mutano-contas": 9, portfolio: 0 },
      },
    ]);

    for (const point of series) {
      expect("ref" in point).toBe(false);
    }
  });

  it("computes uptime percentage and site health status", () => {
    expect(computeUptimePct([])).toBeNull();
    expect(
      computeUptimePct([{ ok: true }, { ok: true }, { ok: false }, { ok: true }]),
    ).toBe(75);

    expect(
      computeSiteStatus({
        healthEnabled: false,
        healthUrl: "https://example.com/health",
        latestCheck: { ok: true },
        uptime24h: 100,
      }),
    ).toBe("unconfigured");

    expect(
      computeSiteStatus({
        healthEnabled: true,
        healthUrl: null,
        latestCheck: { ok: true },
        uptime24h: 100,
      }),
    ).toBe("unconfigured");

    expect(
      computeSiteStatus({
        healthEnabled: true,
        healthUrl: "https://example.com/health",
        latestCheck: { ok: false },
        uptime24h: 80,
      }),
    ).toBe("offline");

    expect(
      computeSiteStatus({
        healthEnabled: true,
        healthUrl: "https://example.com/health",
        latestCheck: { ok: true },
        uptime24h: 95,
      }),
    ).toBe("degraded");

    expect(
      computeSiteStatus({
        healthEnabled: true,
        healthUrl: "https://example.com/health",
        latestCheck: { ok: true },
        uptime24h: 100,
      }),
    ).toBe("online");
  });

  it("computes period variation safely", () => {
    expect(computeVariationPct(120, 100)).toBe(20);
    expect(computeVariationPct(80, 100)).toBe(-20);
    expect(computeVariationPct(50, 0)).toBeNull();
  });

  it("builds cumulative user growth with gap filling and 365-day cap preserving baseline", () => {
    const now = new Date("2026-12-21T12:00:00.000Z");

    expect(buildCumulativeUserGrowth([], now)).toEqual([]);

    const short = buildCumulativeUserGrowth(
      [
        { day: "2026-12-19", newUsers: 3 },
        { day: "2026-12-21", newUsers: 2 },
      ],
      now,
    );

    expect(short).toEqual([
      { day: "2026-12-19", newUsers: 3, totalUsers: 3 },
      { day: "2026-12-20", newUsers: 0, totalUsers: 3 },
      { day: "2026-12-21", newUsers: 2, totalUsers: 5 },
    ]);

    const long = buildCumulativeUserGrowth(
      [
        { day: "2025-01-01", newUsers: 10 },
        { day: "2026-12-21", newUsers: 4 },
      ],
      now,
    );

    expect(long).toHaveLength(MAX_GROWTH_TIMELINE_DAYS);
    expect(long[0].totalUsers).toBe(10);
    expect(long[long.length - 1]).toEqual({
      day: "2026-12-21",
      newUsers: 4,
      totalUsers: 14,
    });
    for (const point of long) {
      expect("ref" in point).toBe(false);
    }
  });

  it("extracts product KPIs capped at 3 with format and hint defaults", () => {
    const payload = snapshotFixture({
      kpis: [
        { key: "tx", label: "Transações", value: 1200 },
        { key: "rate", label: "Taxa", value: 42.5, format: "percent", hint: "7d" },
        { key: "a", label: "A", value: 1 },
        { key: "b", label: "B", value: 2 },
      ],
    });

    expect(extractProductKpis(payload)).toEqual([
      { key: "tx", label: "Transações", value: 1200, format: "number", hint: null },
      { key: "rate", label: "Taxa", value: 42.5, format: "percent", hint: "7d" },
      { key: "a", label: "A", value: 1, format: "number", hint: null },
    ]);
    expect(extractProductKpis(null)).toEqual([]);
    expect(extractProductKpis(snapshotFixture({}))).toEqual([]);
  });

  it("keeps only warn and danger adoption items as alerts", () => {
    const payload = snapshotFixture({
      adoption: [
        { key: "of", label: "Open Finance com erro", value: 2, tone: "danger" },
        { key: "tg", label: "Telegram", value: 0, tone: "warn" },
        { key: "ok", label: "Contas", value: 10, tone: "ok" },
        { key: "plain", label: "Metas", value: 3 },
      ],
    });

    expect(extractAdoptionAlerts(payload)).toEqual([
      { key: "of", label: "Open Finance com erro", value: 2, tone: "danger" },
      { key: "tg", label: "Telegram", value: 0, tone: "warn" },
    ]);
    expect(extractAdoptionAlerts(null)).toEqual([]);
  });

  it("ranks adoption highlights by tone and caps them at 4", () => {
    const payload = snapshotFixture({
      adoption: [
        { key: "p1", label: "P1", value: 1 },
        { key: "ok1", label: "OK1", value: 1, tone: "ok" },
        { key: "w1", label: "W1", value: 1, tone: "warn" },
        { key: "p2", label: "P2", value: 1 },
        { key: "d1", label: "D1", value: 1, tone: "danger" },
        { key: "p3", label: "P3", value: 1 },
      ],
    });

    expect(extractAdoptionHighlights(payload).map((i) => i.key)).toEqual([
      "d1",
      "w1",
      "ok1",
      "p1",
    ]);
  });
});

function snapshotFixture(
  overrides: Partial<PulseProductSnapshotV1>,
): PulseProductSnapshotV1 {
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-21T12:00:00.000Z",
    health: { dbOk: true, latencyMs: 12 },
    ...overrides,
  };
}
